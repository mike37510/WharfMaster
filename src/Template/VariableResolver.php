<?php
declare(strict_types=1);

namespace App\Template;

/**
 * Resolves [[token]] placeholders in Compose YAML / env values.
 */
final class VariableResolver
{
    private const TOKEN_RE = '/\[\[([A-Za-z0-9_:-]+)\]\]/';

    /** @var array<string, true> */
    private const RESERVED = [
        'user' => true,
        'username' => true,
        'userid' => true,
        'uuid' => true,
        'date' => true,
        'timestamp' => true,
        'randompassword' => true,
        'inc' => true,
    ];

    /**
     * @param list<array<string, mixed>> $schema variables_json entries
     * @param array<string, string> $values user-supplied values (key => value)
     * @param array{id:int,username:string,role?:int} $user
     * @param callable(string):int $incFn namespace => next counter value
     * @return array{yaml:string,env:list<array{name:string,value:string}>,values:array<string,string>}
     */
    public static function resolve(
        string $composeYaml,
        array $schema,
        array $values,
        array $user,
        callable $incFn,
    ): array {
        $schemaByKey = [];
        foreach ($schema as $field) {
            if (!is_array($field)) {
                continue;
            }
            $key = strtoupper(trim((string) ($field['key'] ?? $field['Key'] ?? '')));
            if ($key === '' || !preg_match('/^[A-Z][A-Z0-9_]*$/', $key)) {
                throw new \InvalidArgumentException('Clé de variable invalide : ' . ($field['key'] ?? ''));
            }
            if (isset(self::RESERVED[strtolower($key)])) {
                throw new \InvalidArgumentException('La clé « ' . $key . ' » est réservée (built-in)');
            }
            $schemaByKey[$key] = $field;
        }

        $resolvedValues = [];
        foreach ($schemaByKey as $key => $field) {
            $required = !empty($field['required']) || !empty($field['Required']);
            $default = (string) ($field['default'] ?? $field['Default'] ?? '');
            $raw = array_key_exists($key, $values)
                ? (string) $values[$key]
                : (array_key_exists(strtolower($key), $values) ? (string) $values[strtolower($key)] : $default);
            if (trim($raw) === '' && $required) {
                $label = (string) ($field['label'] ?? $field['Label'] ?? $key);
                throw new \InvalidArgumentException('Variable requise manquante : ' . $label);
            }
            // Resolve builtins inside defaults / supplied values (e.g. [[randompassword]])
            $resolvedValues[$key] = self::replaceTokens($raw, $resolvedValues, $user, $incFn, false);
        }

        // Also accept extra values not in schema (for Name defaults etc.) but only known keys in template body
        foreach ($values as $k => $v) {
            $key = strtoupper(trim((string) $k));
            if ($key !== '' && !isset($resolvedValues[$key]) && preg_match('/^[A-Z][A-Z0-9_]*$/', $key)
                && !isset(self::RESERVED[strtolower($key)])) {
                $resolvedValues[$key] = (string) $v;
            }
        }

        $yaml = self::replaceTokens($composeYaml, $resolvedValues, $user, $incFn, true);

        $env = [];
        foreach ($resolvedValues as $name => $value) {
            $env[] = ['name' => $name, 'value' => $value];
        }

        return ['yaml' => $yaml, 'env' => $env, 'values' => $resolvedValues];
    }

    /**
     * Collect unique user-variable keys referenced as [[KEY]] in text (excluding builtins).
     * @return list<string>
     */
    public static function discoverUserKeys(string $text): array
    {
        if (!preg_match_all(self::TOKEN_RE, $text, $m)) {
            return [];
        }
        $keys = [];
        foreach ($m[1] as $token) {
            $base = strtolower(explode(':', $token, 2)[0]);
            if (isset(self::RESERVED[$base])) {
                continue;
            }
            $key = strtoupper($token);
            if (preg_match('/^[A-Z][A-Z0-9_]*$/', $key)) {
                $keys[$key] = true;
            }
        }
        return array_keys($keys);
    }

    public static function isReservedKey(string $key): bool
    {
        return isset(self::RESERVED[strtolower(trim($key))]);
    }

    /**
     * @param array<string, string> $userValues
     * @param array{id:int,username:string,role?:int} $user
     * @param callable(string):int $incFn
     */
    private static function replaceTokens(
        string $text,
        array $userValues,
        array $user,
        callable $incFn,
        bool $strictUnknown,
    ): string {
        return (string) preg_replace_callback(self::TOKEN_RE, static function (array $m) use ($userValues, $user, $incFn, $strictUnknown): string {
            $token = $m[1];
            $parts = explode(':', $token, 2);
            $base = strtolower($parts[0]);
            $arg = $parts[1] ?? null;

            return match ($base) {
                'user', 'username' => (string) ($user['username'] ?? ''),
                'userid' => (string) ((int) ($user['id'] ?? 0)),
                'uuid' => self::uuidV4(),
                'date' => gmdate('Y-m-d'),
                'timestamp' => (string) time(),
                'randompassword' => self::randomPassword($arg !== null && $arg !== '' ? (int) $arg : 24),
                'inc' => (string) $incFn($arg ?? ''),
                default => self::resolveUserToken($token, $userValues, $strictUnknown, $m[0]),
            };
        }, $text);
    }

    /**
     * @param array<string, string> $userValues
     */
    private static function resolveUserToken(string $token, array $userValues, bool $strictUnknown, string $raw): string
    {
        $key = strtoupper($token);
        if (isset($userValues[$key])) {
            return $userValues[$key];
        }
        if ($strictUnknown) {
            throw new \InvalidArgumentException('Variable inconnue dans le template : ' . $raw);
        }
        return $raw;
    }

    private static function randomPassword(int $length): string
    {
        $length = max(8, min(128, $length));
        $alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_';
        $max = strlen($alphabet) - 1;
        $out = '';
        for ($i = 0; $i < $length; $i++) {
            $out .= $alphabet[random_int(0, $max)];
        }
        return $out;
    }

    private static function uuidV4(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        $h = bin2hex($b);
        return substr($h, 0, 8) . '-' . substr($h, 8, 4) . '-' . substr($h, 12, 4)
            . '-' . substr($h, 16, 4) . '-' . substr($h, 20, 12);
    }
}
