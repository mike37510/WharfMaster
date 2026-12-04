<?php
declare(strict_types=1);

namespace App\Access;

use App\Docker\Client as DockerClient;
use App\Http\Response;
use App\Security\ContainerPolicy;
use App\Security\DockerApiPolicy;
use App\Storage\Repositories;

/**
 * Applies per-user scoping on Docker Engine API proxy calls.
 */
final class DockerScope
{
    public function __construct(
        private readonly DockerClient $docker,
        private readonly Repositories $repo,
        private readonly int $endpointId = 0,
    ) {
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @param array<string, string> $forwardHeaders
     * @param array<string, mixed> $query
     */
    public function handle(
        array $user,
        string $method,
        string $dockerPath,
        ?string $rawBody,
        array $forwardHeaders,
        array $query,
        string $endpointRole = EndpointAcl::OPERATE,
    ): Response {
        $dockerPath = $dockerPath === '' ? '/' : $dockerPath;
        $method = strtoupper($method);

        if ($endpointRole === EndpointAcl::READ && !in_array($method, ['GET', 'HEAD'], true)) {
            return Response::error('Accès lecture seule sur ce nœud', 403);
        }

        if ($deny = DockerApiPolicy::denyAlways($method, $dockerPath)) {
            return Response::error($deny, 403);
        }
        if (!Ownership::isAdmin($user) && ($deny = DockerApiPolicy::denyNonAdmin($method, $dockerPath))) {
            return Response::error($deny, 403);
        }

        $mineScope = $this->consumeMineScope($query, $dockerPath);
        $mustFilter = $mineScope || !Ownership::isAdmin($user);

        $ownedStacks = !$mustFilter
            ? []
            : $this->accessibleStackNames($user);
        $sharedKeys = !$mustFilter
            ? ['container' => [], 'volume' => [], 'network' => []]
            : $this->sharedDockerKeys($user);
        $ownedKeys = !$mustFilter
            ? ['container' => [], 'volume' => [], 'network' => [], 'image' => []]
            : $this->ownedDockerKeys($user);

        // --- List containers ---
        if ($method === 'GET' && ($dockerPath === '/containers/json' || str_starts_with($dockerPath, '/containers/json?'))) {
            return $this->listContainers($user, $query, $ownedStacks, $ownedKeys['container'], $sharedKeys['container'], $mustFilter);
        }

        // --- Create container ---
        if ($method === 'POST' && ($dockerPath === '/containers/create' || str_starts_with($dockerPath, '/containers/create?'))) {
            return $this->createContainer($user, $rawBody, $forwardHeaders, $query);
        }

        // --- Container by id (inspect / start / stop / logs proxy / etc.) ---
        if (preg_match('#^/containers/([^/]+)(/.*)?$#', $dockerPath, $m)) {
            $denied = $this->assertContainerAccess(
                $m[1],
                $user,
                $ownedStacks,
                $ownedKeys['container'],
                $sharedKeys['container'],
                $method,
            );
            if ($denied) {
                return $denied;
            }
            if ($method === 'DELETE') {
                return $this->forwardAndRelease('container', $m[1], $method, $dockerPath, $rawBody, $forwardHeaders, $query);
            }
        }

        // --- Volumes list ---
        if ($method === 'GET' && ($dockerPath === '/volumes' || $dockerPath === '/volumes/' || str_starts_with($dockerPath, '/volumes?'))) {
            return $this->listVolumes($user, $ownedStacks, $ownedKeys['volume'], $sharedKeys['volume'], $mustFilter);
        }

        // --- Volume create ---
        if ($method === 'POST' && ($dockerPath === '/volumes/create' || str_starts_with($dockerPath, '/volumes/create?'))) {
            return $this->createVolume($user, $rawBody, $forwardHeaders);
        }

        // --- Volume by name (never treat "create" as a volume name) ---
        if (preg_match('#^/volumes/([^/]+)$#', $dockerPath, $m) && strcasecmp($m[1], 'create') !== 0) {
            $volName = rawurldecode($m[1]);
            $denied = $this->assertVolumeAccess($volName, $user, $ownedStacks, $ownedKeys['volume'], $sharedKeys['volume']);
            if ($denied) {
                return $denied;
            }
            if ($method === 'DELETE') {
                return $this->forwardAndRelease('volume', $volName, $method, $dockerPath, $rawBody, $forwardHeaders, $query);
            }
        }

        // --- Networks list ---
        if ($method === 'GET' && ($dockerPath === '/networks' || $dockerPath === '/networks/' || str_starts_with($dockerPath, '/networks?'))) {
            return $this->listNetworks($user, $ownedStacks, $ownedKeys['network'], $sharedKeys['network'], $mustFilter, $mineScope);
        }

        // --- Images list ---
        // Catalogue images : lecture partagée (non-admin voit le pool local).
        // Filtre propriétaire seulement avec scope=mine (dashboard).
        if ($method === 'GET' && ($dockerPath === '/images/json' || str_starts_with($dockerPath, '/images/json?'))) {
            return $this->listImages($user, $query, $ownedStacks, $ownedKeys, $sharedKeys, $mineScope);
        }

        // --- Network create ---
        if ($method === 'POST' && $dockerPath === '/networks/create') {
            return $this->createNetwork($user, $rawBody, $forwardHeaders);
        }

        // --- Network by id ---
        if (preg_match('#^/networks/([^/]+)$#', $dockerPath, $m)) {
            $name = rawurldecode($m[1]);
            if (!in_array($name, ['bridge', 'host', 'none'], true)) {
                $denied = $this->assertNetworkAccess(
                    $name,
                    $user,
                    $ownedStacks,
                    $ownedKeys['network'],
                    $sharedKeys['network'],
                );
                if ($denied) {
                    return $denied;
                }
                if ($method === 'DELETE') {
                    return $this->forwardAndRelease('network', $name, $method, $dockerPath, $rawBody, $forwardHeaders, $query);
                }
            } elseif (!Ownership::isAdmin($user) && in_array($method, ['DELETE', 'POST'], true)) {
                return Response::error('Réseau système protégé', 403);
            }
        }

        // --- Image delete (list filtered above). ---
        if (preg_match('#^/images/([^/]+)$#', $dockerPath, $m) && $method === 'DELETE') {
            $denied = $this->assertImageDelete($m[1], $user, $ownedKeys['image']);
            if ($denied) {
                return $denied;
            }
            return $this->forwardAndRelease('image', rawurldecode($m[1]), $method, $dockerPath, $rawBody, $forwardHeaders, $query);
        }

        // --- Prune: admin only ---
        if (!Ownership::isAdmin($user) && $method === 'POST' && preg_match('#/(containers|images|networks|volumes|build)/prune#', $dockerPath)) {
            return Response::error('Le nettoyage global est réservé aux administrateurs', 403);
        }

        return $this->forward($method, $dockerPath, $rawBody, $forwardHeaders, $query);
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @param list<string> $ownedStacks
     * @param list<string> $ownedKeys
     * @param list<string> $sharedKeys
     */
    private function listContainers(
        array $user,
        array $query,
        array $ownedStacks,
        array $ownedKeys,
        array $sharedKeys,
        bool $mustFilter = true,
    ): Response {
        if (!$mustFilter) {
            return $this->forward('GET', '/containers/json', null, [], $query);
        }
        // Fetch all then filter (compose project OR DB ownership OR share).
        $query['all'] = $query['all'] ?? 'true';
        $res = $this->docker->request('GET', '/containers/json', null, [], $query);
        if ($res['status'] >= 400) {
            return new Response($res['status'], $res['body'], ['Content-Type' => 'application/json']);
        }
        $list = json_decode($res['body'], true);
        if (!is_array($list)) {
            return Response::json([]);
        }
        $ownedKeys = $this->migrateLegacyList('container', $list, $user);
        $filtered = array_values(array_filter($list, function ($c) use ($ownedStacks, $ownedKeys, $sharedKeys) {
            $labels = is_array($c['Labels'] ?? null) ? $c['Labels'] : [];
            if (Ownership::ownsComposeProject($labels, $ownedStacks)) {
                return true;
            }
            $names = is_array($c['Names'] ?? null) ? $c['Names'] : [];
            $id = (string) ($c['Id'] ?? '');
            if ($this->matchesResourceKey($ownedKeys, $id, $names)) {
                return true;
            }
            return $this->matchesResourceKey($sharedKeys, $id, $names);
        }));
        return Response::json($filtered);
    }

    /** @param array{id:int,username:string,role:int} $user */
    private function createContainer(array $user, ?string $rawBody, array $headers, array $query): Response
    {
        $body = json_decode((string) $rawBody, true);
        if (!is_array($body)) {
            $body = [];
        }
        [$body] = ContainerPolicy::sanitizeCreate($body, Ownership::isAdmin($user));
        $body['Labels'] = Ownership::stripLegacyOwnerLabels(
            isset($body['Labels']) && is_array($body['Labels']) ? $body['Labels'] : [],
        );
        $body = self::normalizeDockerCreateMaps($body);
        $res = $this->forward(
            'POST',
            '/containers/create',
            json_encode($body, JSON_UNESCAPED_SLASHES) ?: '{}',
            array_merge($headers, ['Content-Type' => 'application/json']),
            $query,
        );
        if ($res->status >= 200 && $res->status < 300) {
            $data = json_decode($res->body, true);
            $id = is_array($data) ? (string) ($data['Id'] ?? '') : '';
            $name = trim((string) ($query['name'] ?? ''));
            $this->claimForUser('container', $user, $id, $name !== '' ? [$name] : []);
        }
        return $res;
    }

    /**
     * json_decode(…, true) turns JSON {} into []. Docker HostConfig.PortBindings
     * and ExposedPorts must be objects (maps), never arrays.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    private static function normalizeDockerCreateMaps(array $body): array
    {
        if (isset($body['ExposedPorts'])) {
            if (!is_array($body['ExposedPorts']) || $body['ExposedPorts'] === []) {
                unset($body['ExposedPorts']);
            } else {
                foreach ($body['ExposedPorts'] as $port => $spec) {
                    if ($spec === [] || $spec === null || !is_array($spec)) {
                        $body['ExposedPorts'][$port] = new \stdClass();
                    }
                }
            }
        }

        if (isset($body['HostConfig']) && is_array($body['HostConfig'])) {
            $hc = &$body['HostConfig'];
            if (isset($hc['PortBindings'])) {
                if (!is_array($hc['PortBindings']) || $hc['PortBindings'] === [] || array_is_list($hc['PortBindings'])) {
                    unset($hc['PortBindings']);
                } else {
                    // Empty {} / [] bindings = publish on random host port — drop them.
                    // Internal-only ports must use ExposedPorts without PortBindings.
                    foreach ($hc['PortBindings'] as $port => $bindings) {
                        if (!is_array($bindings)) {
                            unset($hc['PortBindings'][$port]);
                            continue;
                        }
                        $fixed = [];
                        foreach ($bindings as $b) {
                            if (!is_array($b) || $b === [] || !self::isAssocPortBinding($b)) {
                                continue;
                            }
                            // Binding sans HostPort (objet vide) = publication aléatoire implicite → drop
                            // HostPort "0" explicite (saisie 0:80) = dynamique volontaire → garder
                            if (!array_key_exists('HostPort', $b) && !array_key_exists('HostIp', $b)) {
                                continue;
                            }
                            $obj = new \stdClass();
                            foreach ($b as $k => $v) {
                                if (is_string($k)) {
                                    $obj->{$k} = $v;
                                }
                            }
                            $fixed[] = $obj;
                        }
                        if ($fixed === []) {
                            unset($hc['PortBindings'][$port]);
                        } else {
                            $hc['PortBindings'][$port] = $fixed;
                        }
                    }
                    if ($hc['PortBindings'] === []) {
                        unset($hc['PortBindings']);
                    }
                }
            }
            // Never publish all image EXPOSE ports by accident
            if (!array_key_exists('PublishAllPorts', $hc)) {
                $hc['PublishAllPorts'] = false;
            }
            // RestartPolicy Name-only maps are fine; empty Volumes/etc. maps → drop
            foreach (['StorageOpt', 'Sysctls', 'Tmpfs'] as $mapKey) {
                if (isset($hc[$mapKey]) && is_array($hc[$mapKey]) && $hc[$mapKey] === []) {
                    unset($hc[$mapKey]);
                }
            }
            // LogConfig.Config is map[string]string — empty {} must not become []
            if (isset($hc['LogConfig'])) {
                if (!is_array($hc['LogConfig']) || array_is_list($hc['LogConfig'])) {
                    unset($hc['LogConfig']);
                } else {
                    $cfg = $hc['LogConfig']['Config'] ?? null;
                    if ($cfg === null || $cfg === [] || !is_array($cfg) || array_is_list($cfg)) {
                        $hc['LogConfig']['Config'] = new \stdClass();
                    }
                }
            }
            unset($hc);
        }

        // NetworkingConfig.EndpointsConfig: each value must be an object, never [].
        if (isset($body['NetworkingConfig']) && is_array($body['NetworkingConfig'])) {
            $nc = &$body['NetworkingConfig'];
            if (isset($nc['EndpointsConfig'])) {
                if (!is_array($nc['EndpointsConfig']) || $nc['EndpointsConfig'] === [] || array_is_list($nc['EndpointsConfig'])) {
                    unset($nc['EndpointsConfig']);
                } else {
                    foreach ($nc['EndpointsConfig'] as $netName => $cfg) {
                        if ($cfg === null || $cfg === [] || !is_array($cfg)) {
                            $nc['EndpointsConfig'][$netName] = new \stdClass();
                            continue;
                        }
                        if (array_is_list($cfg)) {
                            $nc['EndpointsConfig'][$netName] = new \stdClass();
                            continue;
                        }
                        // Empty nested maps (IPAMConfig, etc.) → objects
                        foreach ($cfg as $k => $v) {
                            if ($v === []) {
                                $cfg[$k] = new \stdClass();
                            }
                        }
                        $nc['EndpointsConfig'][$netName] = $cfg === [] ? new \stdClass() : $cfg;
                    }
                }
            }
            if (($nc['EndpointsConfig'] ?? null) === [] || ($nc['EndpointsConfig'] ?? null) === null) {
                unset($nc['EndpointsConfig']);
            }
            if ($nc === []) {
                unset($body['NetworkingConfig']);
            }
            unset($nc);
        }

        return $body;
    }

    /** @param array<mixed> $b */
    private static function isAssocPortBinding(array $b): bool
    {
        foreach (array_keys($b) as $k) {
            if (is_string($k)) {
                return true;
            }
        }
        return false;
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @param list<string> $ownedStacks
     * @param list<string> $ownedKeys
     * @param list<string> $sharedKeys
     */
    private function assertContainerAccess(
        string $id,
        array $user,
        array $ownedStacks,
        array $ownedKeys,
        array $sharedKeys,
        string $method,
    ): ?Response {
        if (Ownership::isAdmin($user)) {
            return null;
        }
        try {
            $info = $this->docker->json('GET', '/containers/' . rawurlencode($id) . '/json');
        } catch (\Throwable) {
            return Response::error('Conteneur introuvable', 404);
        }
        $labels = $info['Config']['Labels'] ?? $info['Labels'] ?? [];
        if (!is_array($labels)) {
            $labels = [];
        }
        $this->migrateLegacyOne('container', (string) ($info['Id'] ?? $id), $labels, [
            (string) ($info['Name'] ?? ''),
        ]);
        $ownedKeys = $this->ownedDockerKeys($user)['container'];
        if (Ownership::ownsComposeProject($labels, $ownedStacks)) {
            return null;
        }
        $names = [];
        if (!empty($info['Name'])) {
            $names[] = (string) $info['Name'];
        }
        $fullId = (string) ($info['Id'] ?? $id);
        if ($this->matchesResourceKey($ownedKeys, $fullId, $names) || $this->matchesResourceKey($ownedKeys, $id, $names)) {
            return null;
        }
        if ($this->matchesResourceKey($sharedKeys, $fullId, $names) || $this->matchesResourceKey($sharedKeys, $id, $names)) {
            return null;
        }
        return Response::error('Accès refusé à ce conteneur', 403);
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @param list<string> $ownedStacks
     * @param list<string> $ownedKeys
     * @param list<string> $sharedKeys
     */
    private function listVolumes(
        array $user,
        array $ownedStacks,
        array $ownedKeys,
        array $sharedKeys,
        bool $mustFilter = true,
    ): Response {
        $res = $this->docker->request('GET', '/volumes');
        if ($res['status'] >= 400) {
            return new Response($res['status'], $res['body'], ['Content-Type' => 'application/json']);
        }
        if (!$mustFilter) {
            return new Response($res['status'], $res['body'], ['Content-Type' => 'application/json']);
        }
        $data = json_decode($res['body'], true);
        if (!is_array($data)) {
            return Response::json(['Volumes' => [], 'Warnings' => null]);
        }
        $vols = $data['Volumes'] ?? [];
        if (!is_array($vols)) {
            $vols = [];
        }
        $ownedKeys = $this->migrateLegacyList('volume', $vols, $user);
        $data['Volumes'] = array_values(array_filter($vols, function ($v) use ($ownedStacks, $ownedKeys, $sharedKeys) {
            $labels = is_array($v['Labels'] ?? null) ? $v['Labels'] : [];
            if (Ownership::ownsComposeProject($labels, $ownedStacks)) {
                return true;
            }
            $name = (string) ($v['Name'] ?? '');
            if ($this->matchesResourceKey($ownedKeys, $name, [$name])) {
                return true;
            }
            return $this->matchesResourceKey($sharedKeys, $name, [$name]);
        }));
        return Response::json($data);
    }

    /** @param array{id:int,username:string,role:int} $user */
    private function createVolume(array $user, ?string $rawBody, array $headers): Response
    {
        $body = json_decode((string) $rawBody, true);
        if (!is_array($body)) {
            $body = [];
        }
        if (isset($body['Labels']) && is_array($body['Labels'])) {
            $body['Labels'] = Ownership::stripLegacyOwnerLabels($body['Labels']);
        }
        $res = $this->forward(
            'POST',
            '/volumes/create',
            json_encode($body, JSON_UNESCAPED_SLASHES) ?: '{}',
            array_merge($headers, ['Content-Type' => 'application/json']),
            [],
        );
        if ($res->status >= 200 && $res->status < 300) {
            $data = json_decode($res->body, true);
            $name = is_array($data) ? (string) ($data['Name'] ?? $body['Name'] ?? '') : (string) ($body['Name'] ?? '');
            $this->claimForUser('volume', $user, $name);
        }
        return $res;
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @param list<string> $ownedStacks
     * @param list<string> $ownedKeys
     * @param list<string> $sharedKeys
     */
    private function assertVolumeAccess(
        string $name,
        array $user,
        array $ownedStacks,
        array $ownedKeys,
        array $sharedKeys,
    ): ?Response {
        if (Ownership::isAdmin($user)) {
            return null;
        }
        try {
            $info = $this->docker->json('GET', '/volumes/' . rawurlencode($name));
        } catch (\Throwable) {
            return Response::error('Volume introuvable', 404);
        }
        $labels = $info['Labels'] ?? [];
        if (!is_array($labels)) {
            $labels = [];
        }
        $volName = (string) ($info['Name'] ?? $name);
        $this->migrateLegacyOne('volume', $volName, $labels, [$volName]);
        $ownedKeys = $this->ownedDockerKeys($user)['volume'];
        if (Ownership::ownsComposeProject($labels, $ownedStacks)) {
            return null;
        }
        if ($this->matchesResourceKey($ownedKeys, $name, [$volName])) {
            return null;
        }
        if ($this->matchesResourceKey($sharedKeys, $name, [$volName])) {
            return null;
        }
        return Response::error('Accès refusé à ce volume', 403);
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @param list<string> $ownedStacks
     * @param list<string> $ownedKeys
     * @param list<string> $sharedKeys
     */
    private function listNetworks(
        array $user,
        array $ownedStacks,
        array $ownedKeys,
        array $sharedKeys,
        bool $mustFilter = true,
        bool $mineScope = false,
    ): Response {
        $res = $this->docker->request('GET', '/networks');
        if ($res['status'] >= 400) {
            return new Response($res['status'], $res['body'], ['Content-Type' => 'application/json']);
        }
        if (!$mustFilter) {
            return new Response($res['status'], $res['body'], ['Content-Type' => 'application/json']);
        }
        $list = json_decode($res['body'], true);
        if (!is_array($list)) {
            return Response::json([]);
        }
        $ownedKeys = $this->migrateLegacyList('network', $list, $user);
        $filtered = array_values(array_filter($list, function ($n) use ($ownedStacks, $ownedKeys, $sharedKeys, $mineScope) {
            $name = (string) ($n['Name'] ?? '');
            // Système : visibles en liste normale, exclus du scope « mine » (dashboard perso)
            if (in_array($name, ['bridge', 'host', 'none'], true)) {
                return !$mineScope;
            }
            $labels = is_array($n['Labels'] ?? null) ? $n['Labels'] : [];
            if (Ownership::ownsComposeProject($labels, $ownedStacks)) {
                return true;
            }
            $id = (string) ($n['Id'] ?? '');
            if ($this->matchesResourceKey($ownedKeys, $id, [$name])) {
                return true;
            }
            return $this->matchesResourceKey($sharedKeys, $id, [$name]);
        }));
        return Response::json($filtered);
    }

    /**
     * Images : pool local partagé par défaut ; filtrées (owned / utilisées par mes conteneurs) si scope=mine.
     *
     * @param array{id:int,username:string,role:int} $user
     * @param array<string, mixed> $query
     * @param list<string> $ownedStacks
     * @param array{container:list<string>,volume:list<string>,network:list<string>,image:list<string>} $ownedKeys
     * @param array{container:list<string>,volume:list<string>,network:list<string>} $sharedKeys
     */
    private function listImages(
        array $user,
        array $query,
        array $ownedStacks,
        array $ownedKeys,
        array $sharedKeys,
        bool $mineScope = false,
    ): Response {
        $res = $this->docker->request('GET', '/images/json', null, [], $query);
        if ($res['status'] >= 400) {
            return new Response($res['status'], $res['body'], ['Content-Type' => 'application/json']);
        }
        if (!$mineScope) {
            return new Response($res['status'], $res['body'], ['Content-Type' => 'application/json']);
        }
        $list = json_decode($res['body'], true);
        if (!is_array($list)) {
            return Response::json([]);
        }
        $imageOwned = $this->migrateLegacyList('image', $list, $user);
        // Images référencées par les conteneurs accessibles
        $usedRefs = [];
        try {
            $cRes = $this->docker->request('GET', '/containers/json', null, [], ['all' => 'true']);
            $containers = ($cRes['status'] < 400) ? (json_decode($cRes['body'], true) ?: []) : [];
            if (is_array($containers)) {
                foreach ($containers as $c) {
                    if (!is_array($c)) {
                        continue;
                    }
                    $labels = is_array($c['Labels'] ?? null) ? $c['Labels'] : [];
                    $names = is_array($c['Names'] ?? null) ? $c['Names'] : [];
                    $id = (string) ($c['Id'] ?? '');
                    $ok = Ownership::ownsComposeProject($labels, $ownedStacks)
                        || $this->matchesResourceKey($ownedKeys['container'] ?? [], $id, $names)
                        || $this->matchesResourceKey($sharedKeys['container'] ?? [], $id, $names);
                    if (!$ok) {
                        continue;
                    }
                    foreach ([(string) ($c['ImageID'] ?? ''), (string) ($c['Image'] ?? '')] as $ref) {
                        if ($ref !== '') {
                            $usedRefs[strtolower($ref)] = true;
                        }
                    }
                }
            }
        } catch (\Throwable) {
            // ignore — fallback owned keys only
        }

        $filtered = array_values(array_filter($list, function ($img) use ($imageOwned, $usedRefs) {
            if (!is_array($img)) {
                return false;
            }
            $id = (string) ($img['Id'] ?? '');
            $tags = is_array($img['RepoTags'] ?? null) ? array_map('strval', $img['RepoTags']) : [];
            if ($this->matchesResourceKey($imageOwned, $id, $tags)) {
                return true;
            }
            $candidates = array_merge([$id], $tags);
            if (strlen($id) > 7) {
                $candidates[] = substr($id, 0, 12);
                if (str_starts_with($id, 'sha256:')) {
                    $candidates[] = substr($id, 7, 12);
                    $candidates[] = $id;
                }
            }
            foreach ($candidates as $ref) {
                $ref = strtolower((string) $ref);
                if ($ref !== '' && isset($usedRefs[$ref])) {
                    return true;
                }
                foreach ($usedRefs as $used => $_) {
                    if ($used !== '' && (str_contains($used, $ref) || str_contains($ref, $used))) {
                        return true;
                    }
                }
            }
            return false;
        }));
        return Response::json($filtered);
    }

    /**
     * WharfMaster scope=mine : forcer le filtre propriétaire même pour un admin (dashboard perso).
     * Retire le param avant forward Docker.
     *
     * @param array<string, mixed> $query
     */
    private function consumeMineScope(array &$query, string $dockerPath): bool
    {
        $mine = false;
        if (($query['scope'] ?? '') === 'mine' || ($query['wm_scope'] ?? '') === 'mine') {
            $mine = true;
        }
        if (!$mine && preg_match('/(?:^|[?&])(?:wm_)?scope=mine(?:&|$)/', $dockerPath)) {
            $mine = true;
        }
        unset($query['scope'], $query['wm_scope']);
        return $mine;
    }

    /** @param array{id:int,username:string,role:int} $user */
    private function createNetwork(array $user, ?string $rawBody, array $headers): Response
    {
        $body = json_decode((string) $rawBody, true);
        if (!is_array($body)) {
            $body = [];
        }
        if (isset($body['Labels']) && is_array($body['Labels'])) {
            $body['Labels'] = Ownership::stripLegacyOwnerLabels($body['Labels']);
        }
        $res = $this->forward(
            'POST',
            '/networks/create',
            json_encode($body, JSON_UNESCAPED_SLASHES) ?: '{}',
            array_merge($headers, ['Content-Type' => 'application/json']),
            [],
        );
        if ($res->status >= 200 && $res->status < 300) {
            $data = json_decode($res->body, true);
            $id = is_array($data) ? (string) ($data['Id'] ?? '') : '';
            $name = (string) ($body['Name'] ?? '');
            $this->claimForUser('network', $user, $id, $name !== '' ? [$name] : []);
        }
        return $res;
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @param list<string> $ownedStacks
     * @param list<string> $ownedKeys
     * @param list<string> $sharedKeys
     */
    private function assertNetworkAccess(
        string $idOrName,
        array $user,
        array $ownedStacks,
        array $ownedKeys,
        array $sharedKeys,
    ): ?Response {
        if (Ownership::isAdmin($user)) {
            return null;
        }
        try {
            $info = $this->docker->json('GET', '/networks/' . rawurlencode($idOrName));
        } catch (\Throwable) {
            return Response::error('Réseau introuvable', 404);
        }
        $labels = $info['Labels'] ?? [];
        if (!is_array($labels)) {
            $labels = [];
        }
        $name = (string) ($info['Name'] ?? $idOrName);
        $id = (string) ($info['Id'] ?? $idOrName);
        $this->migrateLegacyOne('network', $id, $labels, [$name, $idOrName]);
        $ownedKeys = $this->ownedDockerKeys($user)['network'];
        if (Ownership::ownsComposeProject($labels, $ownedStacks)) {
            return null;
        }
        if ($this->matchesResourceKey($ownedKeys, $id, [$name, $idOrName])) {
            return null;
        }
        if ($this->matchesResourceKey($sharedKeys, $id, [$name, $idOrName])) {
            return null;
        }
        return Response::error('Accès refusé à ce réseau', 403);
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @param list<string> $ownedKeys
     */
    private function assertImageDelete(string $ref, array $user, array $ownedKeys): ?Response
    {
        if (Ownership::isAdmin($user)) {
            return null;
        }
        $decoded = rawurldecode($ref);
        try {
            $info = $this->docker->json('GET', '/images/' . rawurlencode($decoded) . '/json');
        } catch (\Throwable) {
            return Response::error('Image introuvable', 404);
        }
        $labels = $info['Config']['Labels'] ?? $info['Labels'] ?? [];
        if (!is_array($labels)) {
            $labels = [];
        }
        $id = (string) ($info['Id'] ?? $decoded);
        $repoTags = is_array($info['RepoTags'] ?? null) ? $info['RepoTags'] : [];
        $extra = array_map('strval', $repoTags);
        $extra[] = $decoded;
        $this->migrateLegacyOne('image', $id, $labels, $extra);
        $ownedKeys = $this->ownedDockerKeys($user)['image'];
        if ($this->matchesResourceKey($ownedKeys, $id, $extra)) {
            return null;
        }
        return Response::error('Vous ne pouvez supprimer que vos propres images', 403);
    }

    /**
     * Owned + shared stacks (compose project names) for this endpoint.
     *
     * @param array{id:int,username:string,role:int} $user
     * @return list<string>
     */
    private function accessibleStackNames(array $user): array
    {
        $rows = $this->repo->listStacksForUser(
            Ownership::username($user),
            false,
            $this->endpointId > 0 ? $this->endpointId : null,
            Ownership::userId($user),
        );
        $names = [];
        foreach ($rows as $stack) {
            $n = (string) ($stack['name'] ?? '');
            if ($n !== '') {
                $names[] = $n;
            }
        }
        return $names;
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @return array{container:list<string>,volume:list<string>,network:list<string>}
     */
    private function sharedDockerKeys(array $user): array
    {
        $uid = Ownership::userId($user);
        $eid = $this->endpointId > 0 ? $this->endpointId : null;
        return [
            'container' => $this->repo->listSharedResourceKeys($uid, 'container', $eid),
            'volume' => $this->repo->listSharedResourceKeys($uid, 'volume', $eid),
            'network' => $this->repo->listSharedResourceKeys($uid, 'network', $eid),
        ];
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @return array{container:list<string>,volume:list<string>,network:list<string>,image:list<string>}
     */
    private function ownedDockerKeys(array $user): array
    {
        $uid = Ownership::userId($user);
        $eid = $this->endpointId > 0 ? $this->endpointId : null;
        return [
            'container' => $this->repo->listOwnedDockerKeys($uid, 'container', $eid),
            'volume' => $this->repo->listOwnedDockerKeys($uid, 'volume', $eid),
            'network' => $this->repo->listOwnedDockerKeys($uid, 'network', $eid),
            'image' => $this->repo->listOwnedDockerKeys($uid, 'image', $eid),
        ];
    }

    /**
     * @param list<string> $keys
     * @param list<string> $names
     */
    private function matchesResourceKey(array $keys, string $id, array $names = []): bool
    {
        if ($keys === []) {
            return false;
        }
        $candidates = [];
        if ($id !== '') {
            $candidates[] = $id;
            if (strlen($id) > 12) {
                $candidates[] = substr($id, 0, 12);
            }
        }
        foreach ($names as $n) {
            $n = ltrim((string) $n, '/');
            if ($n !== '') {
                $candidates[] = $n;
            }
        }
        foreach ($keys as $key) {
            $key = ltrim((string) $key, '/');
            if ($key === '') {
                continue;
            }
            foreach ($candidates as $c) {
                if (strcasecmp($c, $key) === 0) {
                    return true;
                }
                if (strlen($key) >= 12 && str_starts_with(strtolower($c), strtolower($key))) {
                    return true;
                }
                if (strlen($c) >= 12 && str_starts_with(strtolower($key), strtolower($c))) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     * @param list<string> $extraKeys
     */
    public function claimForUser(string $type, array $user, string $primaryKey, array $extraKeys = []): void
    {
        $eid = $this->endpointId > 0 ? $this->endpointId : 1;
        $uid = Ownership::userId($user);
        $uname = Ownership::username($user);
        if ($uid < 1) {
            return;
        }
        if ($primaryKey !== '') {
            $this->repo->claimDockerResource($eid, $type, $primaryKey, $uid, $uname);
        }
        foreach ($extraKeys as $k) {
            $k = trim((string) $k);
            if ($k !== '' && strcasecmp($k, $primaryKey) !== 0) {
                $this->repo->claimDockerResource($eid, $type, $k, $uid, $uname);
            }
        }
    }

    /**
     * @param array<string, mixed>|null $labels
     * @param list<string> $extraKeys
     */
    private function migrateLegacyOne(string $type, string $primaryKey, ?array $labels, array $extraKeys = []): void
    {
        $legacy = Ownership::legacyOwnerFromLabels($labels);
        if ($legacy === null) {
            return;
        }
        $eid = $this->endpointId > 0 ? $this->endpointId : 1;
        $uid = (int) ($legacy['userId'] ?? 0);
        $uname = (string) ($legacy['username'] ?? '');
        if ($uid < 1 && $uname !== '') {
            $row = $this->repo->findUserByUsername($uname);
            $uid = $row ? (int) ($row['id'] ?? 0) : 0;
        }
        if ($uid < 1) {
            return;
        }
        if ($uname === '') {
            $row = $this->repo->findUserById($uid);
            $uname = $row ? (string) ($row['username'] ?? '') : '';
        }
        if ($primaryKey !== '') {
            $this->repo->claimDockerResource($eid, $type, $primaryKey, $uid, $uname);
        }
        foreach ($extraKeys as $k) {
            $k = trim((string) $k);
            if ($k !== '') {
                $this->repo->claimDockerResource($eid, $type, $k, $uid, $uname);
            }
        }
    }

    /**
     * Import legacy dockermanager.owner* labels into DB; refresh owned keys for current user.
     *
     * @param list<array<string, mixed>> $items
     * @param array{id:int,username:string,role:int} $user
     * @return list<string>
     */
    private function migrateLegacyList(string $type, array $items, array $user): array
    {
        foreach ($items as $item) {
            if (!is_array($item)) {
                continue;
            }
            $labels = is_array($item['Labels'] ?? null) ? $item['Labels'] : [];
            if ($type === 'container') {
                $id = (string) ($item['Id'] ?? '');
                $names = is_array($item['Names'] ?? null) ? array_map('strval', $item['Names']) : [];
                $this->migrateLegacyOne($type, $id, $labels, $names);
            } elseif ($type === 'volume') {
                $name = (string) ($item['Name'] ?? '');
                $this->migrateLegacyOne($type, $name, $labels, [$name]);
            } elseif ($type === 'image') {
                $id = (string) ($item['Id'] ?? '');
                $tags = is_array($item['RepoTags'] ?? null) ? array_map('strval', $item['RepoTags']) : [];
                $this->migrateLegacyOne($type, $id, $labels, $tags);
            } else {
                $id = (string) ($item['Id'] ?? '');
                $name = (string) ($item['Name'] ?? '');
                $this->migrateLegacyOne($type, $id, $labels, $name !== '' ? [$name] : []);
            }
        }
        return $this->ownedDockerKeys($user)[$type] ?? [];
    }

    /**
     * @param array<string, string> $headers
     * @param array<string, mixed> $query
     */
    private function forwardAndRelease(
        string $type,
        string $key,
        string $method,
        string $path,
        ?string $body,
        array $headers,
        array $query,
    ): Response {
        $res = $this->forward($method, $path, $body, $headers, $query);
        if ($res->status >= 200 && $res->status < 300) {
            $eid = $this->endpointId > 0 ? $this->endpointId : 1;
            $this->repo->releaseDockerResource($eid, $type, $key);
        }
        return $res;
    }

    /**
     * Public helper for volume browser / logs / exec routes.
     * @param array{id:int,username:string,role:int} $user
     */
    public function canAccessContainer(string $id, array $user): bool
    {
        $owned = $this->ownedDockerKeys($user)['container'];
        $shared = $this->sharedDockerKeys($user)['container'];
        return $this->assertContainerAccess(
            $id,
            $user,
            $this->accessibleStackNames($user),
            $owned,
            $shared,
            'GET',
        ) === null;
    }

    /**
     * @param array{id:int,username:string,role:int} $user
     */
    public function canAccessVolume(string $name, array $user): bool
    {
        $owned = $this->ownedDockerKeys($user)['volume'];
        $shared = $this->sharedDockerKeys($user)['volume'];
        return $this->assertVolumeAccess(
            $name,
            $user,
            $this->accessibleStackNames($user),
            $owned,
            $shared,
        ) === null;
    }

    /**
     * @param array<string, string> $headers
     * @param array<string, mixed> $query
     */
    private function forward(
        string $method,
        string $path,
        ?string $body,
        array $headers,
        array $query,
    ): Response {
        try {
            $result = $this->docker->request($method, $path, $body, $headers, $query);
        } catch (\Throwable $e) {
            return Response::error($e->getMessage(), 502);
        }
        $outHeaders = [];
        foreach (['Content-Type', 'Content-Length', 'Docker-Experimental', 'Ostype', 'Server', 'Api-Version'] as $h) {
            foreach ($result['headers'] as $name => $value) {
                if (strcasecmp($name, $h) === 0) {
                    $outHeaders[$name] = $value;
                }
            }
        }
        if (!isset($outHeaders['Content-Type'])) {
            $outHeaders['Content-Type'] = 'application/json';
        }
        return new Response($result['status'], $result['body'], $outHeaders);
    }
}
