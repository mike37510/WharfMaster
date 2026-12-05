<?php
declare(strict_types=1);

namespace App\Http\Controllers;

use App\Access\EndpointAcl;
use App\Access\Ownership;
use App\Http\Request;
use App\Http\Response;

/**
 * Aggregated infra graph for future diagram / automation clients.
 *
 * GET /api/topology?endpointId=&scope=mine&includeStopped=1
 */
final class TopologyController extends BaseController
{
    public function getTopology(Request $request, array $user): Response
    {
        $endpointFilter = $request->query('endpointId');
        $endpointId = ($endpointFilter !== null && (int) $endpointFilter > 0)
            ? (int) $endpointFilter
            : null;

        $scope = strtolower(trim((string) ($request->query('scope') ?? '')));
        $mine = $scope === 'mine';

        $includeStoppedRaw = strtolower(trim((string) ($request->query('includeStopped') ?? '1')));
        $includeStopped = !in_array($includeStoppedRaw, ['0', 'false', 'no'], true);

        $allEps = $this->endpointAcl->filterEndpoints($user, $this->repo->listEndpoints());
        if ($endpointId !== null) {
            $allEps = array_values(array_filter(
                $allEps,
                static fn (array $ep): bool => (int) ($ep['id'] ?? 0) === $endpointId,
            ));
            if ($allEps === []) {
                $ep = $this->repo->getEndpoint($endpointId);
                if (!$ep) {
                    return Response::error('Environnement introuvable', 404);
                }
                return Response::error('Accès refusé à ce nœud', 403);
            }
        }

        $endpointsOut = [];
        $stacksOut = [];
        $networksOut = [];
        $volumesOut = [];
        $containersOut = [];
        $links = [];
        /** @var array<string, true> */
        $volumeKeysSeen = [];

        $isAdmin = Ownership::isGlobalAdmin($user);
        $stackRows = $this->repo->listStacksForUser(
            Ownership::username($user),
            $isAdmin,
            $endpointId,
            Ownership::userId($user),
        );
        if ($endpointId === null && !$isAdmin) {
            $stackRows = array_values(array_filter(
                $stackRows,
                fn (array $s): bool => $this->canAccessStack($s, $user),
            ));
        }
        if ($mine && $isAdmin) {
            $uname = Ownership::username($user);
            $stackRows = array_values(array_filter(
                $stackRows,
                static fn (array $s): bool => strcasecmp((string) ($s['created_by'] ?? ''), $uname) === 0,
            ));
        }

        $stacksByEp = [];
        foreach ($stackRows as $stack) {
            $sid = (int) ($stack['id'] ?? 0);
            $eid = (int) ($stack['endpoint_id'] ?? 0);
            $name = (string) ($stack['name'] ?? '');
            $stacksOut[] = [
                'id' => $sid,
                'name' => $name,
                'endpointId' => $eid,
                'status' => (int) ($stack['status'] ?? 0),
            ];
            $stacksByEp[$eid][$name] = $sid;
            $links[] = [
                'type' => 'endpoint_stack',
                'from' => 'e:' . $eid,
                'to' => 's:' . $sid,
            ];
        }

        foreach ($allEps as $ep) {
            $eid = (int) ($ep['id'] ?? 0);
            $kind = (string) ($ep['kind'] ?? 'local');
            $stored = (int) ($ep['status'] ?? 1);
            $status = $stored === 0 ? 2 : 1;
            $reachable = false;

            if ($stored !== 0) {
                try {
                    $reachable = $this->dockerForEndpoint($ep)->ping();
                    $status = $reachable ? 1 : 2;
                } catch (\Throwable) {
                    $status = 2;
                    $reachable = false;
                }
            }

            $endpointsOut[] = [
                'id' => $eid,
                'name' => (string) ($ep['node_name'] ?? $ep['name'] ?? ('node-' . $eid)),
                'kind' => $kind,
                'status' => $status,
            ];

            if (!$reachable || $stored === 0) {
                continue;
            }
            if ($deny = $this->assertEndpointUsable($ep)) {
                continue;
            }

            $role = $this->endpointAcl->roleFor($user, $eid);
            if ($role === EndpointAcl::NONE) {
                if ($this->repo->userHasSharesOnEndpoint(Ownership::userId($user), $eid)) {
                    $role = EndpointAcl::OPERATE;
                } else {
                    continue;
                }
            }

            $scopedUser = $this->endpointAcl->withEndpointContext($user, $role);
            $scopeDocker = $this->scopeForEndpoint($ep);
            $query = ['all' => 'true'];
            if ($mine) {
                $query['scope'] = 'mine';
            }

            $containers = $this->decodeScopedList(
                $scopeDocker->handle($scopedUser, 'GET', '/containers/json', null, [], $query, $role),
            );
            $networks = $this->decodeScopedList(
                $scopeDocker->handle(
                    $scopedUser,
                    'GET',
                    '/networks',
                    null,
                    [],
                    $mine ? ['scope' => 'mine'] : [],
                    $role,
                ),
            );
            $volMetaByName = [];
            foreach ($this->decodeVolumesList(
                $scopeDocker->handle(
                    $scopedUser,
                    'GET',
                    '/volumes',
                    null,
                    [],
                    $mine ? ['scope' => 'mine'] : [],
                    $role,
                ),
            ) as $dv) {
                $vname = (string) ($dv['Name'] ?? '');
                if ($vname === '') {
                    continue;
                }
                $volMetaByName[$vname] = [
                    'driver' => (string) ($dv['Driver'] ?? ''),
                    'scope' => (string) ($dv['Scope'] ?? ''),
                    'mountpoint' => (string) ($dv['Mountpoint'] ?? ''),
                ];
            }

            $netById = [];
            $netByName = [];
            $epNetworks = [];
            foreach ($networks as $net) {
                if (!is_array($net)) {
                    continue;
                }
                $nid = (string) ($net['Id'] ?? '');
                $nname = (string) ($net['Name'] ?? '');
                if ($nid === '' || $nname === '') {
                    continue;
                }
                $ipam = is_array($net['IPAM'] ?? null) ? $net['IPAM'] : [];
                $cfg = is_array($ipam['Config'] ?? null) ? ($ipam['Config'][0] ?? []) : [];
                if (!is_array($cfg)) {
                    $cfg = [];
                }
                $row = [
                    'id' => $nid,
                    'name' => $nname,
                    'endpointId' => $eid,
                    'driver' => (string) ($net['Driver'] ?? ''),
                    'subnet' => (string) ($cfg['Subnet'] ?? ''),
                    'gateway' => (string) ($cfg['Gateway'] ?? ''),
                ];
                $epNetworks[] = $row;
                $netById[$nid] = $row;
                $netByName[$nname] = $row;
            }

            foreach ($containers as $c) {
                if (!is_array($c)) {
                    continue;
                }
                $state = strtolower((string) ($c['State'] ?? ''));
                if (!$includeStopped && $state !== 'running') {
                    continue;
                }

                $cid = (string) ($c['Id'] ?? '');
                if ($cid === '') {
                    continue;
                }
                $names = is_array($c['Names'] ?? null) ? $c['Names'] : [];
                $cname = $this->containerDisplayName($names, $cid);
                $labels = is_array($c['Labels'] ?? null) ? $c['Labels'] : [];
                $stackName = (string) ($labels['com.docker.compose.project'] ?? '');

                $nets = [];
                $ns = is_array($c['NetworkSettings']['Networks'] ?? null)
                    ? $c['NetworkSettings']['Networks']
                    : [];
                foreach ($ns as $nname => $ninfo) {
                    if (!is_array($ninfo)) {
                        continue;
                    }
                    $nid = (string) ($ninfo['NetworkID'] ?? '');
                    $ip = (string) ($ninfo['IPAddress'] ?? '');
                    if ($nid === '' && isset($netByName[(string) $nname])) {
                        $nid = (string) $netByName[(string) $nname]['id'];
                    }
                    $nets[] = [
                        'id' => $nid,
                        'name' => (string) $nname,
                        'ip' => $ip,
                    ];
                    if ($nid !== '') {
                        $links[] = [
                            'type' => 'container_network',
                            'from' => 'c:' . $cid,
                            'to' => 'n:' . $nid,
                        ];
                    }
                }

                $ports = [];
                foreach (is_array($c['Ports'] ?? null) ? $c['Ports'] : [] as $p) {
                    if (!is_array($p)) {
                        continue;
                    }
                    $ports[] = [
                        'public' => isset($p['PublicPort']) ? (int) $p['PublicPort'] : null,
                        'private' => isset($p['PrivatePort']) ? (int) $p['PrivatePort'] : null,
                        'type' => (string) ($p['Type'] ?? 'tcp'),
                        'ip' => (string) ($p['IP'] ?? ''),
                    ];
                }

                $volumes = [];
                foreach (is_array($c['Mounts'] ?? null) ? $c['Mounts'] : [] as $m) {
                    if (!is_array($m)) {
                        continue;
                    }
                    $mType = strtolower((string) ($m['Type'] ?? ''));
                    $mName = (string) ($m['Name'] ?? '');
                    $mSource = (string) ($m['Source'] ?? '');
                    $mDest = (string) ($m['Destination'] ?? '');
                    $volEntry = [
                        'source' => $mSource !== '' ? $mSource : $mName,
                        'destination' => $mDest,
                        'type' => $mType !== '' ? $mType : 'volume',
                        'name' => $mName !== '' ? $mName : null,
                        'rw' => !array_key_exists('RW', $m) || !empty($m['RW']),
                    ];
                    $volumes[] = $volEntry;

                    // Nœuds graphe : volumes nommés uniquement (évite le bruit des binds)
                    if ($mType !== 'volume' || $mName === '') {
                        continue;
                    }
                    $vid = 'v:' . $eid . ':' . $mName;
                    if (!isset($volumeKeysSeen[$vid])) {
                        $volumeKeysSeen[$vid] = true;
                        $meta = $volMetaByName[$mName] ?? [];
                        $volumesOut[] = [
                            'id' => $vid,
                            'name' => $mName,
                            'endpointId' => $eid,
                            'driver' => (string) ($meta['driver'] ?? 'local'),
                            'scope' => (string) ($meta['scope'] ?? ''),
                            'mountpoint' => (string) ($meta['mountpoint'] ?? $mSource),
                        ];
                    }
                    $links[] = [
                        'type' => 'container_volume',
                        'from' => 'c:' . $cid,
                        'to' => $vid,
                        'destination' => $mDest,
                        'rw' => !array_key_exists('RW', $m) || !empty($m['RW']),
                    ];
                }

                $containersOut[] = [
                    'id' => $cid,
                    'name' => $cname,
                    'endpointId' => $eid,
                    'state' => $state !== '' ? $state : (string) ($c['Status'] ?? ''),
                    'image' => (string) ($c['Image'] ?? ''),
                    'stackName' => $stackName !== '' ? $stackName : null,
                    'networks' => $nets,
                    'ports' => $ports,
                    'volumes' => $volumes,
                ];

                if ($stackName !== '' && isset($stacksByEp[$eid][$stackName])) {
                    $links[] = [
                        'type' => 'stack_container',
                        'from' => 's:' . $stacksByEp[$eid][$stackName],
                        'to' => 'c:' . $cid,
                    ];
                }
            }

            // Builtins (bridge/host/none) only if a listed container is attached; keep other networks.
            $usedNetIds = [];
            foreach ($links as $link) {
                if (($link['type'] ?? '') !== 'container_network') {
                    continue;
                }
                $to = (string) ($link['to'] ?? '');
                if (str_starts_with($to, 'n:')) {
                    $usedNetIds[substr($to, 2)] = true;
                }
            }
            foreach ($epNetworks as $row) {
                $nname = (string) ($row['name'] ?? '');
                $nid = (string) ($row['id'] ?? '');
                $builtin = in_array($nname, ['bridge', 'host', 'none'], true);
                if ($builtin && !isset($usedNetIds[$nid])) {
                    continue;
                }
                $networksOut[] = $row;
            }
        }

        return Response::json([
            'generatedAt' => gmdate('c'),
            'endpoints' => $endpointsOut,
            'stacks' => $stacksOut,
            'networks' => $networksOut,
            'volumes' => $volumesOut,
            'containers' => $containersOut,
            'links' => $links,
        ]);
    }

    /** @return list<array<string, mixed>> */
    private function decodeScopedList(Response $res): array
    {
        if ($res->status >= 400) {
            return [];
        }
        $data = json_decode($res->body, true);
        return is_array($data) ? array_values(array_filter($data, 'is_array')) : [];
    }

    /** @return list<array<string, mixed>> */
    private function decodeVolumesList(Response $res): array
    {
        if ($res->status >= 400) {
            return [];
        }
        $data = json_decode($res->body, true);
        if (!is_array($data)) {
            return [];
        }
        if (isset($data['Volumes']) && is_array($data['Volumes'])) {
            return array_values(array_filter($data['Volumes'], 'is_array'));
        }
        // Liste déjà plate (proxy scopé)
        if ($data !== [] && array_is_list($data)) {
            return array_values(array_filter($data, 'is_array'));
        }
        return [];
    }

    /** @param list<string> $names */
    private function containerDisplayName(array $names, string $id): string
    {
        foreach ($names as $n) {
            $n = ltrim((string) $n, '/');
            if ($n !== '') {
                return $n;
            }
        }
        return substr($id, 0, 12);
    }
}
