<?php
declare(strict_types=1);

namespace App\Access;

/**
 * Multi-user isolation for WharfMaster resources.
 *
 * Admins (role=1) see everything. Other users see:
 * - app records they own (stacks via created_by, registries, …);
 * - Docker objects claimed in docker_resource_owners;
 * - Compose resources whose project matches an owned/shared stack
 *   (label com.docker.compose.project — set by Compose itself, not by WharfMaster).
 *
 * WharfMaster no longer injects dockermanager.owner* labels.
 */
final class Ownership
{
    /** Legacy labels (read-only for one-shot migration into DB). */
    public const LEGACY_LABEL_OWNER = 'dockermanager.owner';
    public const LEGACY_LABEL_OWNER_ID = 'dockermanager.owner_id';

    public const COMPOSE_PROJECT = 'com.docker.compose.project';

    /** @param array{id?:int,username?:string,role?:int,_endpointAdmin?:bool} $user */
    public static function isAdmin(array $user): bool
    {
        if (!empty($user['_endpointAdmin'])) {
            return true;
        }
        return (int) ($user['role'] ?? 0) === 1;
    }

    /** Global instance admin (ignores endpoint-level admin). */
    public static function isGlobalAdmin(array $user): bool
    {
        return (int) ($user['role'] ?? 0) === 1;
    }

    /** @param array{id?:int,username?:string,role?:int} $user */
    public static function username(array $user): string
    {
        return (string) ($user['username'] ?? '');
    }

    /** @param array{id?:int,username?:string,role?:int} $user */
    public static function userId(array $user): int
    {
        return (int) ($user['id'] ?? 0);
    }

    /**
     * Container/volume/network belongs to a Compose project the user can access.
     *
     * @param array<string, mixed>|null $labels
     * @param list<string> $ownedStackNames
     */
    public static function ownsComposeProject(?array $labels, array $ownedStackNames): bool
    {
        if ($ownedStackNames === [] || !is_array($labels)) {
            return false;
        }
        $project = (string) ($labels[self::COMPOSE_PROJECT] ?? '');
        if ($project === '') {
            return false;
        }
        foreach ($ownedStackNames as $name) {
            if (strcasecmp($project, (string) $name) === 0) {
                return true;
            }
        }
        return false;
    }

    /**
     * @param array<string, mixed>|null $labels
     * @return array<string, mixed>
     */
    public static function stripLegacyOwnerLabels(?array $labels): array
    {
        $out = [];
        if (!is_array($labels)) {
            return $out;
        }
        foreach ($labels as $k => $v) {
            if (!is_string($k)) {
                continue;
            }
            if ($k === self::LEGACY_LABEL_OWNER || $k === self::LEGACY_LABEL_OWNER_ID) {
                continue;
            }
            $out[$k] = $v;
        }
        return $out;
    }

    /**
     * Read legacy owner labels for migration into docker_resource_owners.
     *
     * @param array<string, mixed>|null $labels
     * @return array{userId:int, username:string}|null
     */
    public static function legacyOwnerFromLabels(?array $labels): ?array
    {
        if (!is_array($labels) || $labels === []) {
            return null;
        }
        $ownerId = (int) ($labels[self::LEGACY_LABEL_OWNER_ID] ?? 0);
        $owner = trim((string) ($labels[self::LEGACY_LABEL_OWNER] ?? ''));
        if ($ownerId <= 0 && $owner === '') {
            return null;
        }
        return [
            'userId' => $ownerId,
            'username' => $owner,
        ];
    }
}
