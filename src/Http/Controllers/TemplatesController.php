<?php
declare(strict_types=1);

namespace App\Http\Controllers;

use App\Access\Ownership;
use App\Http\Request;
use App\Http\Response;
use App\Template\OfficialCatalog;
use App\Template\VariableResolver;

final class TemplatesController extends BaseController
{
    private const SLUG_RE = '/^[a-z0-9][a-z0-9_-]{2,63}$/';
    private const TITLE_MIN = 3;
    private const TITLE_MAX = 80;
    private const DESC_MIN = 20;

    private function officialCatalog(): OfficialCatalog
    {
        return OfficialCatalog::fromConfig($this->config);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function listTemplates(Request $request, array $user): Response
    {
        $filter = (string) ($request->query('filter') ?? $request->query('Filter') ?? '');
        $teamIds = $this->repo->listTeamIdsForUser(Ownership::userId($user));
        $rows = $this->repo->listTemplatesForUser(
            Ownership::userId($user),
            $teamIds,
            Ownership::isAdmin($user),
            $filter !== '' ? $filter : null,
        );
        return Response::json(array_map(
            fn (array $row): array => $this->formatTemplate($row, $user),
            $rows,
        ));
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function getTemplate(int $id, array $user): Response
    {
        $row = $this->repo->getTemplate($id);
        if (!$row || !$this->canAccessTemplate($row, $user)) {
            return Response::error('Template introuvable', 404);
        }
        return Response::json($this->formatTemplate($row, $user));
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function createTemplate(Request $request, array $user): Response
    {
        $parsed = $this->parseTemplateBody($request->json(), null);
        if ($parsed instanceof Response) {
            return $parsed;
        }
        if ($this->repo->getTemplateBySlug($parsed['slug'])) {
            return Response::error('Ce slug est déjà utilisé', 409);
        }
        $row = $this->repo->createTemplate(
            $parsed['slug'],
            $parsed['title'],
            $parsed['description'],
            $parsed['compose'],
            $parsed['variables'],
            Ownership::userId($user),
            Ownership::username($user),
            $parsed['is_public'],
            Ownership::userId($user),
            Ownership::username($user),
        );
        $this->audit($user, 'template.create', 'Création du template « ' . $parsed['title'] . ' »', $request, [
            'templateId' => (int) ($row['id'] ?? 0),
            'slug' => $parsed['slug'],
        ]);
        return Response::json($this->formatTemplate($row, $user), 201);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function updateTemplate(int $id, Request $request, array $user): Response
    {
        $existing = $this->repo->getTemplate($id);
        if (!$existing || !$this->canAccessTemplate($existing, $user)) {
            return Response::error('Template introuvable', 404);
        }
        if (!$this->canManageTemplate($existing, $user)) {
            return Response::error('Seul le propriétaire ou un admin peut modifier ce template', 403);
        }
        $parsed = $this->parseTemplateBody($request->json(), $existing);
        if ($parsed instanceof Response) {
            return $parsed;
        }
        $other = $this->repo->getTemplateBySlug($parsed['slug']);
        if ($other && (int) ($other['id'] ?? 0) !== $id) {
            return Response::error('Ce slug est déjà utilisé', 409);
        }
        $row = $this->repo->updateTemplate(
            $id,
            $parsed['slug'],
            $parsed['title'],
            $parsed['description'],
            $parsed['compose'],
            $parsed['variables'],
            $parsed['is_public'],
            Ownership::userId($user),
            Ownership::username($user),
        );
        $this->audit($user, 'template.update', 'Mise à jour du template « ' . $parsed['title'] . ' »', $request, [
            'templateId' => $id,
        ]);
        return Response::json($this->formatTemplate($row ?? $existing, $user));
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function deleteTemplate(int $id, Request $request, array $user): Response
    {
        $existing = $this->repo->getTemplate($id);
        if (!$existing || !$this->canAccessTemplate($existing, $user)) {
            return Response::error('Template introuvable', 404);
        }
        if (!$this->canManageTemplate($existing, $user)) {
            return Response::error('Seul le propriétaire ou un admin peut supprimer ce template', 403);
        }
        $this->repo->deleteTemplate($id);
        $this->audit($user, 'template.delete', 'Suppression du template « ' . ($existing['title'] ?? $id) . ' »', $request, [
            'templateId' => $id,
        ]);
        return Response::json(['Ok' => true]);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function deployTemplate(int $id, Request $request, array $user): Response
    {
        $row = $this->repo->getTemplate($id);
        if (!$row || !$this->canAccessTemplate($row, $user)) {
            return Response::error('Template introuvable', 404);
        }
        $body = $request->json();
        $endpointId = (int) ($request->query('endpointId')
            ?? $body['EndpointId']
            ?? $body['endpointId']
            ?? 0);
        $valuesRaw = $body['Values'] ?? $body['values'] ?? [];
        if (!is_array($valuesRaw)) {
            $valuesRaw = [];
        }
        $values = [];
        foreach ($valuesRaw as $k => $v) {
            $values[(string) $k] = is_scalar($v) || $v === null ? (string) $v : '';
        }
        $schema = json_decode((string) ($row['variables_json'] ?? '[]'), true);
        if (!is_array($schema)) {
            $schema = [];
        }
        try {
            $resolved = VariableResolver::resolve(
                (string) ($row['compose_yaml'] ?? ''),
                $schema,
                $values,
                $user,
                fn (string $ns): int => $this->repo->nextTemplateCounter($id, $ns),
            );
        } catch (\InvalidArgumentException $e) {
            return Response::error($e->getMessage(), 400);
        }

        $name = trim((string) ($body['Name'] ?? $body['name'] ?? ''));
        if ($name === '') {
            $slug = (string) ($row['slug'] ?? 'tpl');
            $inc = $this->repo->nextTemplateCounter($id, 'stackname');
            $name = $slug . '-' . $inc;
        }
        // Resolve any leftover tokens in the stack name (e.g. user typed [[user]])
        try {
            $nameResolved = VariableResolver::resolve(
                $name,
                [],
                $resolved['values'],
                $user,
                fn (string $ns): int => $this->repo->nextTemplateCounter($id, $ns !== '' ? $ns : 'name'),
            );
            $name = $nameResolved['yaml'];
        } catch (\InvalidArgumentException $e) {
            return Response::error($e->getMessage(), 400);
        }
        $name = preg_replace('/[^a-zA-Z0-9_.-]+/', '-', $name) ?? $name;
        $name = trim($name, '-_.');
        if ($name === '') {
            return Response::error('Nom de stack invalide après résolution', 400);
        }

        $pullImages = !empty($body['PullImages']) || !empty($body['pullImages']) || !empty($body['Pull']);
        $result = $this->createComposeStackDeployment(
            $user,
            $endpointId,
            $name,
            $resolved['yaml'],
            $resolved['env'],
            $pullImages,
            true,
        );
        if ($result instanceof Response) {
            return $result;
        }
        $stack = $result['stack'];
        $pinnedPorts = [];
        try {
            $pinnedPorts = $this->pinEphemeralPortsAfterDeploy(
                $stack,
                $endpointId,
                $name,
                $resolved['yaml'],
                $resolved['env'],
                $user,
            );
            if ($pinnedPorts !== []) {
                $fresh = $this->repo->getStack((int) ($stack['id'] ?? 0));
                if (is_array($fresh)) {
                    $stack = $fresh;
                }
            }
        } catch (\Throwable $e) {
            error_log('[WharfMaster] pin ephemeral ports: ' . $e->getMessage());
        }
        $this->audit($user, 'template.deploy', 'Déploiement du template « ' . ($row['title'] ?? $id) . ' » → stack « ' . $name . ' »', $request, [
            'templateId' => $id,
            'stackId' => (int) ($stack['id'] ?? 0),
            'name' => $name,
            'endpointId' => $endpointId,
            'pinnedPorts' => $pinnedPorts,
        ]);
        return Response::json([
            'Stack' => $this->formatStack($stack),
            'TemplateId' => $id,
            'PinnedPorts' => $pinnedPorts,
        ], 201);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function duplicateTemplate(int $id, Request $request, array $user): Response
    {
        $existing = $this->repo->getTemplate($id);
        if (!$existing || !$this->canAccessTemplate($existing, $user)) {
            return Response::error('Template introuvable', 404);
        }
        $baseSlug = (string) ($existing['slug'] ?? 'template');
        $slug = $baseSlug . '-copy';
        $i = 2;
        while ($this->repo->getTemplateBySlug($slug)) {
            $slug = $baseSlug . '-copy-' . $i;
            $i++;
        }
        $vars = json_decode((string) ($existing['variables_json'] ?? '[]'), true);
        $row = $this->repo->createTemplate(
            $slug,
            trim((string) ($existing['title'] ?? 'Template') . ' (copie)'),
            (string) ($existing['description'] ?? ''),
            (string) ($existing['compose_yaml'] ?? ''),
            is_array($vars) ? $vars : [],
            Ownership::userId($user),
            Ownership::username($user),
            false,
            Ownership::userId($user),
            Ownership::username($user),
            'Duplication du template #' . $id
        );
        $this->audit($user, 'template.duplicate', 'Duplication du template « ' . ($existing['title'] ?? $id) . ' »', $request, [
            'templateId' => $id,
            'duplicateId' => (int) ($row['id'] ?? 0),
        ]);
        return Response::json($this->formatTemplate($row, $user), 201);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function listVersions(int $id, array $user): Response
    {
        $row = $this->repo->getTemplate($id);
        if (!$row || !$this->canAccessTemplate($row, $user)) {
            return Response::error('Template introuvable', 404);
        }
        return Response::json(array_map([$this, 'formatVersion'], $this->repo->listTemplateVersions($id)));
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function restoreVersion(int $id, int $versionId, Request $request, array $user): Response
    {
        $existing = $this->repo->getTemplate($id);
        if (!$existing || !$this->canAccessTemplate($existing, $user)) {
            return Response::error('Template introuvable', 404);
        }
        if (!$this->canManageTemplate($existing, $user)) {
            return Response::error('Seul le propriétaire ou un admin peut restaurer une version', 403);
        }
        $version = $this->repo->getTemplateVersion($id, $versionId);
        if (!$version) {
            return Response::error('Version introuvable', 404);
        }
        $vars = json_decode((string) ($version['variables_json'] ?? '[]'), true);
        $row = $this->repo->updateTemplate(
            $id,
            (string) ($version['slug'] ?? $existing['slug'] ?? ''),
            (string) ($version['title'] ?? $existing['title'] ?? ''),
            (string) ($version['description'] ?? $existing['description'] ?? ''),
            (string) ($version['compose_yaml'] ?? $existing['compose_yaml'] ?? ''),
            is_array($vars) ? $vars : [],
            !empty($existing['is_public']),
            Ownership::userId($user),
            Ownership::username($user),
            'Restauration version v' . (int) ($version['version_no'] ?? 0)
        );
        $this->audit($user, 'template.restore_version', 'Restauration template #' . $id . ' ← version #' . $versionId, $request, [
            'templateId' => $id,
            'versionId' => $versionId,
        ]);
        return Response::json($this->formatTemplate($row ?? $existing, $user));
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function listShares(int $id, array $user): Response
    {
        $row = $this->repo->getTemplate($id);
        if (!$row || !$this->canAccessTemplate($row, $user)) {
            return Response::error('Template introuvable', 404);
        }
        if (!$this->canManageTemplate($row, $user)) {
            return Response::error('Seul le propriétaire peut gérer le partage', 403);
        }
        return Response::json(array_map([$this, 'formatShare'], $this->repo->listTemplateShares($id)));
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function createShare(int $id, Request $request, array $user): Response
    {
        $row = $this->repo->getTemplate($id);
        if (!$row || !$this->canAccessTemplate($row, $user)) {
            return Response::error('Template introuvable', 404);
        }
        if (!$this->canManageTemplate($row, $user)) {
            return Response::error('Seul le propriétaire peut gérer le partage', 403);
        }
        $body = $request->json();
        $granteeType = strtolower(trim((string) ($body['GranteeType'] ?? $body['granteeType'] ?? 'user')));
        if (!in_array($granteeType, ['user', 'team'], true)) {
            return Response::error('GranteeType doit être user ou team', 400);
        }
        $granteeId = (int) ($body['GranteeId'] ?? $body['granteeId'] ?? $body['GranteeUserId'] ?? $body['UserId'] ?? $body['TeamId'] ?? 0);
        if ($granteeId < 1) {
            return Response::error('GranteeId requis', 400);
        }
        if ($granteeType === 'user') {
            if ($granteeId === Ownership::userId($user)) {
                return Response::error('Impossible de partager avec soi-même', 400);
            }
            if (!$this->repo->findUserById($granteeId)) {
                return Response::error('Utilisateur introuvable', 404);
            }
        } else {
            $team = $this->repo->getTeam($granteeId);
            if (!$team) {
                return Response::error('Équipe introuvable', 404);
            }
        }
        $share = $this->repo->createTemplateShare($id, $granteeType, $granteeId, Ownership::userId($user));
        $this->audit($user, 'template.share', 'Partage template #' . $id . ' → ' . $granteeType . ':' . $granteeId, $request, [
            'templateId' => $id,
            'granteeType' => $granteeType,
            'granteeId' => $granteeId,
        ]);
        return Response::json($this->formatShare($share), 201);
    }

    /** @param array{id:int,username:string,role:int} $user */
    public function deleteShare(int $id, int $shareId, Request $request, array $user): Response
    {
        $row = $this->repo->getTemplate($id);
        if (!$row || !$this->canAccessTemplate($row, $user)) {
            return Response::error('Template introuvable', 404);
        }
        if (!$this->canManageTemplate($row, $user)) {
            return Response::error('Seul le propriétaire peut gérer le partage', 403);
        }
        $share = $this->repo->getTemplateShare($shareId);
        if (!$share || (int) ($share['template_id'] ?? 0) !== $id) {
            return Response::error('Partage introuvable', 404);
        }
        $this->repo->deleteTemplateShare($shareId);
        $this->audit($user, 'template.unshare', 'Suppression partage template #' . $shareId, $request, [
            'templateId' => $id,
            'shareId' => $shareId,
        ]);
        return Response::json(['Ok' => true]);
    }

    /**
     * @param array<string, mixed> $body
     * @param array<string, mixed>|null $existing
     * @return array{slug:string,title:string,description:string,compose:string,variables:list<array<string,mixed>>,is_public:bool}|Response
     */
    private function parseTemplateBody(array $body, ?array $existing): array|Response
    {
        $slug = strtolower(trim((string) ($body['Slug'] ?? $body['slug'] ?? ($existing['slug'] ?? ''))));
        $title = trim((string) ($body['Title'] ?? $body['title'] ?? ($existing['title'] ?? '')));
        $description = trim((string) ($body['Description'] ?? $body['description'] ?? ($existing['description'] ?? '')));
        $compose = (string) ($body['ComposeYaml'] ?? $body['composeYaml'] ?? $body['StackFileContent'] ?? ($existing['compose_yaml'] ?? ''));
        // Défaut : aucun partage (privé). Public seulement si explicitement demandé.
        $isPublic = array_key_exists('IsPublic', $body) || array_key_exists('isPublic', $body) || array_key_exists('Public', $body)
            ? !empty($body['IsPublic'] ?? $body['isPublic'] ?? $body['Public'] ?? false)
            : ($existing !== null ? !empty($existing['is_public']) : false);

        if ($slug === '' || !preg_match(self::SLUG_RE, $slug)) {
            return Response::error('Slug invalide (3–64 car., a-z 0-9 _ -, commence par alphanumérique)', 400);
        }
        if (mb_strlen($title) < self::TITLE_MIN || mb_strlen($title) > self::TITLE_MAX) {
            return Response::error('Titre requis (3–80 caractères)', 400);
        }
        if (mb_strlen($description) < self::DESC_MIN) {
            return Response::error('Description requise (minimum ' . self::DESC_MIN . ' caractères) — expliquez ce que fait le template', 400);
        }
        if (trim($compose) === '') {
            return Response::error('Le contenu Compose est requis', 400);
        }
        if (!preg_match('/^\s*services\s*:/mi', $compose)) {
            return Response::error('Le YAML Compose doit contenir au moins une section services:', 400);
        }

        $variablesRaw = $body['Variables'] ?? $body['variables'] ?? null;
        if ($variablesRaw === null && $existing !== null) {
            $decoded = json_decode((string) ($existing['variables_json'] ?? '[]'), true);
            $variablesRaw = is_array($decoded) ? $decoded : [];
        }
        if (!is_array($variablesRaw)) {
            $variablesRaw = [];
        }
        $variables = [];
        $seen = [];
        foreach ($variablesRaw as $v) {
            if (!is_array($v)) {
                continue;
            }
            $key = strtoupper(trim((string) ($v['Key'] ?? $v['key'] ?? '')));
            if ($key === '' || !preg_match('/^[A-Z][A-Z0-9_]*$/', $key)) {
                return Response::error('Clé de variable invalide : ' . ($v['Key'] ?? $v['key'] ?? ''), 400);
            }
            if (VariableResolver::isReservedKey($key)) {
                return Response::error('La clé « ' . $key . ' » est réservée', 400);
            }
            if (isset($seen[$key])) {
                return Response::error('Variable en double : ' . $key, 400);
            }
            $seen[$key] = true;
            $type = strtolower(trim((string) ($v['Type'] ?? $v['type'] ?? 'string')));
            if (!in_array($type, ['string', 'password', 'number', 'text'], true)) {
                $type = 'string';
            }
            $label = trim((string) ($v['Label'] ?? $v['label'] ?? $key));
            $default = (string) ($v['Default'] ?? $v['default'] ?? '');
            $help = trim((string) ($v['Help'] ?? $v['help'] ?? ''));
            // Port variables always default to 0 (Docker ephemeral, then pinned).
            if (preg_match('/PORT/i', $key) || preg_match('/\bport\b/i', $label)) {
                $default = '0';
                if ($type === 'string') {
                    $type = 'number';
                }
                if ($help === '') {
                    $help = '0 = auto Docker, figé après déploiement';
                }
                if ($label === '' || strcasecmp($label, $key) === 0) {
                    $label = 'Port hôte';
                }
            }
            $variables[] = [
                'key' => $key,
                'label' => $label,
                'type' => $type,
                'required' => !empty($v['Required']) || !empty($v['required']),
                'default' => $default,
                'help' => $help,
            ];
        }

        preg_match_all('/\[\[([A-Za-z0-9_:-]+)\]\]/', $compose, $matches);
        $declared = array_fill_keys(array_keys($seen), true);
        $missing = [];
        foreach (($matches[1] ?? []) as $token) {
            $base = strtoupper(trim((string) explode(':', (string) $token, 2)[0]));
            if ($base === '' || VariableResolver::isReservedKey($base)) {
                continue;
            }
            if (!isset($declared[$base])) {
                $missing[$base] = true;
            }
        }
        if ($missing !== []) {
            return Response::error(
                'Variables détectées dans le YAML mais absentes du formulaire: ' . implode(', ', array_keys($missing))
                . '. Utilisez "Détecter depuis le YAML" ou ajoutez-les manuellement.',
                400
            );
        }

        return [
            'slug' => $slug,
            'title' => $title,
            'description' => $description,
            'compose' => $compose,
            'variables' => $variables,
            'is_public' => $isPublic,
        ];
    }

    /** @param array<string, mixed> $row */
    private function formatShare(array $row): array
    {
        return [
            'Id' => (int) ($row['id'] ?? 0),
            'TemplateId' => (int) ($row['template_id'] ?? 0),
            'GranteeType' => (string) ($row['grantee_type'] ?? 'user'),
            'GranteeId' => (int) ($row['grantee_id'] ?? 0),
            'GranteeName' => (string) ($row['grantee_name'] ?? ''),
            'CreatedByUserId' => (int) ($row['created_by_user_id'] ?? 0),
            'CreatedAt' => (int) ($row['created_at'] ?? 0),
        ];
    }

    /** @param array<string, mixed> $row */
    private function formatVersion(array $row): array
    {
        return [
            'Id' => (int) ($row['id'] ?? 0),
            'TemplateId' => (int) ($row['template_id'] ?? 0),
            'VersionNo' => (int) ($row['version_no'] ?? 0),
            'Slug' => (string) ($row['slug'] ?? ''),
            'Title' => (string) ($row['title'] ?? ''),
            'Description' => (string) ($row['description'] ?? ''),
            'ComposeYaml' => (string) ($row['compose_yaml'] ?? ''),
            'Variables' => json_decode((string) ($row['variables_json'] ?? '[]'), true) ?: [],
            'CreatedByUserId' => (int) ($row['created_by_user_id'] ?? 0),
            'CreatedByUsername' => (string) ($row['created_by_username'] ?? ''),
            'Note' => (string) ($row['note'] ?? ''),
            'CreatedAt' => (int) ($row['created_at'] ?? 0),
        ];
    }

    /**
     * Liste depuis le cache local (instantané). Déclenche une sync fond si > 24 h.
     * GET /api/templates/official
     *
     * @param array{id:int,username:string,role:int} $user
     */
    public function listOfficial(Request $request, array $user): Response
    {
        unset($user, $request);
        $cat = $this->officialCatalog();
        $items = $cat->listFromCache();
        $needsSync = $cat->needsSync();
        $syncStarted = false;
        if ($needsSync) {
            $bg = $cat->startBackgroundSync();
            $syncStarted = !empty($bg['Started']);
        }
        return Response::json([
            'Items' => $items,
            'Repo' => $cat->repo(),
            'Branch' => $cat->branch(),
            'SyncedAt' => $cat->lastSyncAt(),
            'NeedsSync' => $needsSync,
            'SyncStarted' => $syncStarted,
            'SyncRunning' => $cat->isSyncRunning(),
            'SyncTtlSeconds' => OfficialCatalog::SYNC_TTL,
        ]);
    }

    /**
     * Lance (ou signale) une sync catalogue en arrière-plan — ne bloque pas.
     * POST /api/templates/official/sync
     *
     * @param array{id:int,username:string,role:int} $user
     */
    public function syncOfficial(Request $request, array $user): Response
    {
        unset($user);
        $cat = $this->officialCatalog();
        $force = in_array(strtolower((string) ($request->query('force') ?? '')), ['1', 'true', 'yes'], true);
        $bg = $cat->startBackgroundSync($force);
        return Response::json([
            'Started' => !empty($bg['Started']),
            'Reason' => $bg['Reason'] ?? null,
            'NeedsSync' => $cat->needsSync(),
            'SyncRunning' => $cat->isSyncRunning(),
            'SyncedAt' => $cat->lastSyncAt(),
        ]);
    }

    /**
     * Détail depuis le cache local (fallback réseau si cache manquant).
     * GET /api/templates/official/{slug}
     *
     * @param array{id:int,username:string,role:int} $user
     */
    public function getOfficial(string $slug, array $user): Response
    {
        unset($user);
        $cat = $this->officialCatalog();
        if ($cat->needsSync()) {
            $cat->startBackgroundSync();
        }
        try {
            return Response::json($cat->getTemplate($slug, true));
        } catch (\InvalidArgumentException $e) {
            return Response::error($e->getMessage(), 400);
        } catch (\Throwable $e) {
            return Response::error($e->getMessage(), 502);
        }
    }

    /**
     * Déploie la dernière version Git du template officiel.
     * POST /api/templates/official/{slug}/deploy
     *
     * @param array{id:int,username:string,role:int} $user
     */
    public function deployOfficial(string $slug, Request $request, array $user): Response
    {
        try {
            $tpl = $this->officialCatalog()->fetchLatest($slug);
        } catch (\InvalidArgumentException $e) {
            return Response::error($e->getMessage(), 400);
        } catch (\Throwable $e) {
            return Response::error($e->getMessage(), 502);
        }

        $body = $request->json();
        $endpointId = (int) ($request->query('endpointId')
            ?? $body['EndpointId']
            ?? $body['endpointId']
            ?? 0);
        $valuesRaw = $body['Values'] ?? $body['values'] ?? [];
        if (!is_array($valuesRaw)) {
            $valuesRaw = [];
        }
        $values = [];
        foreach ($valuesRaw as $k => $v) {
            $values[(string) $k] = is_scalar($v) || $v === null ? (string) $v : '';
        }
        $schema = [];
        foreach ($tpl['Variables'] as $v) {
            if (!is_array($v)) {
                continue;
            }
            $schema[] = [
                'key' => (string) ($v['Key'] ?? ''),
                'label' => (string) ($v['Label'] ?? ''),
                'type' => (string) ($v['Type'] ?? 'string'),
                'required' => !empty($v['Required']),
                'default' => (string) ($v['Default'] ?? ''),
                'help' => (string) ($v['Help'] ?? ''),
            ];
        }
        $catalogSlug = (string) ($tpl['Slug'] ?? $slug);
        try {
            $resolved = VariableResolver::resolve(
                (string) ($tpl['ComposeYaml'] ?? ''),
                $schema,
                $values,
                $user,
                fn (string $ns): int => $this->repo->nextCatalogCounter($catalogSlug, $ns),
            );
        } catch (\InvalidArgumentException $e) {
            return Response::error($e->getMessage(), 400);
        }

        $name = trim((string) ($body['Name'] ?? $body['name'] ?? ''));
        if ($name === '') {
            $inc = $this->repo->nextCatalogCounter($catalogSlug, 'stackname');
            $name = $catalogSlug . '-' . $inc;
        }
        try {
            $nameResolved = VariableResolver::resolve(
                $name,
                [],
                $resolved['values'],
                $user,
                fn (string $ns): int => $this->repo->nextCatalogCounter($catalogSlug, $ns !== '' ? $ns : 'name'),
            );
            $name = $nameResolved['yaml'];
        } catch (\InvalidArgumentException $e) {
            return Response::error($e->getMessage(), 400);
        }
        $name = preg_replace('/[^a-zA-Z0-9_.-]+/', '-', $name) ?? $name;
        $name = trim($name, '-_.');
        if ($name === '') {
            return Response::error('Nom de stack invalide après résolution', 400);
        }

        $pullImages = !empty($body['PullImages']) || !empty($body['pullImages']) || !empty($body['Pull']);
        $result = $this->createComposeStackDeployment(
            $user,
            $endpointId,
            $name,
            $resolved['yaml'],
            $resolved['env'],
            $pullImages,
            true,
        );
        if ($result instanceof Response) {
            return $result;
        }
        $stack = $result['stack'];
        $pinnedPorts = [];
        try {
            $pinnedPorts = $this->pinEphemeralPortsAfterDeploy(
                $stack,
                $endpointId,
                $name,
                $resolved['yaml'],
                $resolved['env'],
                $user,
            );
            if ($pinnedPorts !== []) {
                $fresh = $this->repo->getStack((int) ($stack['id'] ?? 0));
                if (is_array($fresh)) {
                    $stack = $fresh;
                }
            }
        } catch (\Throwable $e) {
            error_log('[WharfMaster] pin ephemeral ports (official): ' . $e->getMessage());
        }
        $this->audit($user, 'template.official.deploy', 'Déploiement catalogue officiel « ' . ($tpl['Title'] ?? $slug) . ' » → stack « ' . $name . ' »', $request, [
            'slug' => $catalogSlug,
            'version' => $tpl['Version'] ?? '',
            'stackId' => (int) ($stack['id'] ?? 0),
            'name' => $name,
            'endpointId' => $endpointId,
            'pinnedPorts' => $pinnedPorts,
        ]);
        return Response::json([
            'Stack' => $this->formatStack($stack),
            'Slug' => $catalogSlug,
            'PinnedPorts' => $pinnedPorts,
        ], 201);
    }

    /**
     * Duplique la dernière version Git en template local (privé).
     * POST /api/templates/official/{slug}/duplicate
     *
     * @param array{id:int,username:string,role:int} $user
     */
    public function duplicateOfficial(string $slug, Request $request, array $user): Response
    {
        try {
            $tpl = $this->officialCatalog()->fetchLatest($slug);
        } catch (\InvalidArgumentException $e) {
            return Response::error($e->getMessage(), 400);
        } catch (\Throwable $e) {
            return Response::error($e->getMessage(), 502);
        }

        $baseSlug = (string) ($tpl['Slug'] ?? $slug);
        $newSlug = $baseSlug . '-copy';
        $i = 2;
        while ($this->repo->getTemplateBySlug($newSlug)) {
            $newSlug = $baseSlug . '-copy-' . $i;
            $i++;
        }
        $vars = [];
        foreach ($tpl['Variables'] as $v) {
            if (!is_array($v)) {
                continue;
            }
            $vars[] = [
                'key' => (string) ($v['Key'] ?? ''),
                'label' => (string) ($v['Label'] ?? ''),
                'type' => (string) ($v['Type'] ?? 'string'),
                'required' => !empty($v['Required']),
                'default' => (string) ($v['Default'] ?? ''),
                'help' => (string) ($v['Help'] ?? ''),
            ];
        }
        $row = $this->repo->createTemplate(
            $newSlug,
            trim((string) ($tpl['Title'] ?? $baseSlug) . ' (copie)'),
            (string) ($tpl['Description'] ?? ''),
            (string) ($tpl['ComposeYaml'] ?? ''),
            $vars,
            Ownership::userId($user),
            Ownership::username($user),
            false,
            Ownership::userId($user),
            Ownership::username($user),
            'Duplication catalogue officiel « ' . $baseSlug . ' »'
        );
        $this->audit($user, 'template.official.duplicate', 'Duplication catalogue officiel « ' . $baseSlug . ' »', $request, [
            'slug' => $baseSlug,
            'duplicateId' => (int) ($row['id'] ?? 0),
        ]);
        return Response::json($this->formatTemplate($row, $user), 201);
    }
}
