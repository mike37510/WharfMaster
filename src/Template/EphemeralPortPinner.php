<?php
declare(strict_types=1);

namespace App\Template;

use App\Docker\Client as DockerClient;

/**
 * After Compose publishes host port 0 (Docker-assigned), rewrite the stack
 * Compose + env so the same host ports are reused on the next start/redeploy.
 */
final class EphemeralPortPinner
{
    /**
     * @param list<array{name?:string,value?:string}|array{Name?:string,Value?:string}> $env
     * @return array{
     *   yaml: string,
     *   env: list<array{name:string,value:string}>,
     *   pinned: list<array{service:string,containerPort:int,hostPort:int}>
     * }
     */
    public static function pin(DockerClient $docker, string $projectName, string $yaml, array $env): array
    {
        $assigned = self::collectAssignedPorts($docker, $projectName);
        if ($assigned === []) {
            return [
                'yaml' => $yaml,
                'env' => self::normalizeEnv($env),
                'pinned' => [],
            ];
        }

        $pinned = [];
        $newYaml = self::rewriteYaml($yaml, $assigned, $pinned);
        $newEnv = self::rewriteEnv(self::normalizeEnv($env), $pinned);

        return [
            'yaml' => $newYaml,
            'env' => $newEnv,
            'pinned' => $pinned,
        ];
    }

    /**
     * @return array<string, array<int, int>> service => [containerPort => hostPort]
     */
    private static function collectAssignedPorts(DockerClient $docker, string $projectName): array
    {
        $projectName = strtolower(trim($projectName));
        if ($projectName === '') {
            return [];
        }
        $filters = json_encode([
            'label' => ['com.docker.compose.project=' . $projectName],
        ], JSON_UNESCAPED_SLASHES);
        $list = $docker->json('GET', '/containers/json', null, [
            'all' => 'true',
            'filters' => $filters ?: '{}',
        ]);
        if (!is_array($list)) {
            return [];
        }

        /** @var array<string, array<int, int>> $out */
        $out = [];
        foreach ($list as $c) {
            if (!is_array($c)) {
                continue;
            }
            $labels = is_array($c['Labels'] ?? null) ? $c['Labels'] : [];
            $service = trim((string) ($labels['com.docker.compose.service'] ?? ''));
            if ($service === '') {
                $service = '_default';
            }
            $ports = is_array($c['Ports'] ?? null) ? $c['Ports'] : [];
            foreach ($ports as $p) {
                if (!is_array($p)) {
                    continue;
                }
                $pub = (int) ($p['PublicPort'] ?? 0);
                $priv = (int) ($p['PrivatePort'] ?? 0);
                if ($pub < 1 || $priv < 1) {
                    continue;
                }
                $out[$service][$priv] = $pub;
            }
        }
        return $out;
    }

    /**
     * @param array<string, array<int, int>> $assigned
     * @param list<array{service:string,containerPort:int,hostPort:int}> $pinned
     */
    private static function rewriteYaml(string $yaml, array $assigned, array &$pinned): string
    {
        $lines = preg_split("/\r\n|\n|\r/", $yaml) ?: [];
        $inServices = false;
        $serviceIndent = -1;
        $currentService = '';
        $out = [];

        foreach ($lines as $line) {
            if (preg_match('/^(\s*)services\s*:\s*(?:#.*)?$/', $line, $m)) {
                $inServices = true;
                $serviceIndent = strlen(str_replace("\t", '  ', $m[1])) + 2;
                $currentService = '';
                $out[] = $line;
                continue;
            }

            if ($inServices) {
                $expanded = str_replace("\t", '  ', $line);
                if (preg_match('/^(\s*)([A-Za-z0-9._-]+)\s*:\s*(?:#.*)?$/', $expanded, $sm)) {
                    $ind = strlen($sm[1]);
                    // Top-level key under services (sibling of a service) ends services block
                    if ($ind === 0 && !preg_match('/^(version|name|services|networks|volumes|configs|secrets)\s*:/', $expanded)) {
                        // keep going — unusual
                    }
                    if ($ind === 0 && preg_match('/^(networks|volumes|configs|secrets|x-|name|version)\s*:/', ltrim($expanded))) {
                        $inServices = false;
                        $currentService = '';
                    } elseif ($ind === $serviceIndent || ($serviceIndent < 0 && $ind === 2)) {
                        if ($serviceIndent < 0) {
                            $serviceIndent = $ind;
                        }
                        $currentService = $sm[2];
                    }
                }

                $mapped = self::rewritePortLine($line, $currentService, $assigned, $pinned);
                $out[] = $mapped;
                continue;
            }

            $out[] = $line;
        }

        return implode("\n", $out);
    }

    /**
     * @param array<string, array<int, int>> $assigned
     * @param list<array{service:string,containerPort:int,hostPort:int}> $pinned
     */
    private static function rewritePortLine(string $line, string $service, array $assigned, array &$pinned): string
    {
        // Short form: "0:80", '0:80/tcp', "127.0.0.1:0:80", 0:80
        // Groups: 1=prefix, 2=quote, 3=ip, 4=containerPort, 5=proto, 6=trailing comment
        // Closing quote is matched with (?:\2) — non-capturing, so we don't duplicate it in $suffix.
        if (!preg_match(
            '/^(\s*-\s*)(["\']?)(?:(\d{1,3}(?:\.\d{1,3}){3}|\[?[0-9a-fA-F:]+\]?):)?0:(\d{1,5})(\/[a-zA-Z0-9]+)?(?:\2)(\s*(?:#.*)?)?$/',
            $line,
            $m
        )) {
            // Long form published: 0 or "0"
            if (preg_match('/^(\s*published\s*:\s*)(["\']?)0(?:\2)(\s*(?:#.*)?)?$/i', $line, $lm)) {
                // Need container target from nearby context — skip long form without target (handled rarely)
                return $line;
            }
            return $line;
        }

        $containerPort = (int) $m[4];
        $hostPort = self::lookupHostPort($service, $containerPort, $assigned);
        if ($hostPort < 1) {
            return $line;
        }

        $pinned[] = [
            'service' => $service !== '' ? $service : '_default',
            'containerPort' => $containerPort,
            'hostPort' => $hostPort,
        ];

        $quote = $m[2];
        $ip = ($m[3] ?? '') !== '' ? $m[3] . ':' : '';
        $proto = $m[5] ?? '';
        $suffix = $m[6] ?? '';
        return $m[1] . $quote . $ip . $hostPort . ':' . $containerPort . $proto . $quote . $suffix;
    }

    /**
     * @param array<string, array<int, int>> $assigned
     */
    private static function lookupHostPort(string $service, int $containerPort, array $assigned): int
    {
        if ($service !== '' && isset($assigned[$service][$containerPort])) {
            return (int) $assigned[$service][$containerPort];
        }
        // Fallback: first service that publishes this container port
        foreach ($assigned as $ports) {
            if (isset($ports[$containerPort])) {
                return (int) $ports[$containerPort];
            }
        }
        return 0;
    }

    /**
     * @param list<array{name:string,value:string}> $env
     * @param list<array{service:string,containerPort:int,hostPort:int}> $pinned
     * @return list<array{name:string,value:string}>
     */
    private static function rewriteEnv(array $env, array $pinned): array
    {
        if ($pinned === []) {
            return $env;
        }
        $queue = array_values(array_unique(array_map(
            static fn (array $p): int => (int) $p['hostPort'],
            $pinned
        )));
        $qi = 0;
        $out = [];
        foreach ($env as $row) {
            $name = (string) ($row['name'] ?? '');
            $value = (string) ($row['value'] ?? '');
            if ($value === '0' && $name !== '' && preg_match('/PORT/i', $name) && isset($queue[$qi])) {
                $value = (string) $queue[$qi];
                $qi++;
            }
            $out[] = ['name' => $name, 'value' => $value];
        }
        return $out;
    }

    /**
     * @param list<array{name?:string,value?:string}|array{Name?:string,Value?:string}> $env
     * @return list<array{name:string,value:string}>
     */
    private static function normalizeEnv(array $env): array
    {
        $out = [];
        foreach ($env as $row) {
            if (!is_array($row)) {
                continue;
            }
            $name = (string) ($row['name'] ?? $row['Name'] ?? '');
            if ($name === '') {
                continue;
            }
            $out[] = [
                'name' => $name,
                'value' => (string) ($row['value'] ?? $row['Value'] ?? ''),
            ];
        }
        return $out;
    }
}
