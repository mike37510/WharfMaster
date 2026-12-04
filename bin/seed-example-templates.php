<?php
declare(strict_types=1);

/**
 * Seed a few Compose templates for testing (privés par défaut).
 *
 *   php bin/seed-example-templates.php
 *   # or inside container:
 *   docker exec wharfmaster php /var/www/html/bin/seed-example-templates.php
 */

$root = dirname(__DIR__);
if (is_file($root . '/vendor/autoload.php')) {
    require_once $root . '/vendor/autoload.php';
} else {
    spl_autoload_register(static function (string $class) use ($root): void {
        if (!str_starts_with($class, 'App\\')) {
            return;
        }
        $path = $root . '/src/' . str_replace('\\', '/', substr($class, 4)) . '.php';
        if (is_file($path)) {
            require_once $path;
        }
    });
}

$config = require $root . '/config/app.php';
$db = new \App\Storage\Database($config['sqlite_path']);
$db->migrate();
$repo = new \App\Storage\Repositories($db->pdo());

$admin = null;
foreach ($repo->listUsers() as $u) {
    if ((int) ($u['role'] ?? 0) === 1) {
        $admin = $u;
        break;
    }
}
if (!$admin) {
    fwrite(STDERR, "Aucun admin trouvé — créez un compte admin d’abord.\n");
    exit(1);
}
$ownerId = (int) $admin['id'];
$ownerUsername = (string) $admin['username'];

$examples = [
    [
        'slug' => 'nginx-hello',
        'title' => 'Nginx Hello',
        'description' => "Petit serveur Nginx Alpine pour tester le déploiement d’un template. "
            . "Expose un port hôte configurable. Utilise [[user]] et [[inc]] dans le nom du conteneur.",
        'public' => false,
        'variables' => [
            ['key' => 'HOST_PORT', 'label' => 'Port hôte', 'type' => 'number', 'required' => true, 'default' => '0', 'help' => '0 = Docker choisit un port libre, puis figé dans la stack'],
            ['key' => 'APP_NAME', 'label' => 'Nom du conteneur', 'type' => 'string', 'required' => true, 'default' => 'nginx-[[user]]', 'help' => ''],
        ],
        'compose' => <<<'YAML'
services:
  web:
    image: nginx:alpine
    container_name: [[APP_NAME]]
    ports:
      - "[[HOST_PORT]]:80"
    labels:
      wharfmaster.template: nginx-hello
      wharfmaster.owner: "[[user]]"
    restart: unless-stopped
YAML,
    ],
    [
        'slug' => 'whoami',
        'title' => 'Whoami (Traefik demo)',
        'description' => "Service whoami (containous/traefik) pour vérifier le réseau et les variables. "
            . "Idéal pour un smoke test rapide du catalogue templates.",
        'public' => false,
        'variables' => [
            ['key' => 'HOST_PORT', 'label' => 'Port hôte', 'type' => 'number', 'required' => true, 'default' => '0', 'help' => '0 = auto Docker, figé après déploiement'],
            ['key' => 'INSTANCE', 'label' => 'Nom d’instance', 'type' => 'string', 'required' => true, 'default' => 'whoami-[[inc]]', 'help' => 'Incrémente à chaque deploy si vous laissez [[inc]]'],
        ],
        'compose' => <<<'YAML'
services:
  whoami:
    image: traefik/whoami:v1.10
    container_name: [[INSTANCE]]
    ports:
      - "[[HOST_PORT]]:80"
    environment:
      WHOAMI_NAME: "[[INSTANCE]]"
      DEPLOYED_BY: "[[user]]"
      DEPLOYED_AT: "[[timestamp]]"
    restart: unless-stopped
YAML,
    ],
    [
        'slug' => 'mariadb-dev',
        'title' => 'MariaDB Dev',
        'description' => "Base MariaDB pour développement. Mot de passe root généré via [[randompassword]] "
            . "si vous laissez le défaut. Volume nommé pour persister les données. Ne pas exposer en prod sans durcissement.",
        'public' => false,
        'variables' => [
            ['key' => 'DB_NAME', 'label' => 'Nom de la base', 'type' => 'string', 'required' => true, 'default' => 'appdb', 'help' => ''],
            ['key' => 'DB_USER', 'label' => 'Utilisateur', 'type' => 'string', 'required' => true, 'default' => 'app', 'help' => ''],
            ['key' => 'DB_PASSWORD', 'label' => 'Mot de passe user', 'type' => 'password', 'required' => true, 'default' => '[[randompassword:20]]', 'help' => 'Généré automatiquement si vide au sens default'],
            ['key' => 'ROOT_PASSWORD', 'label' => 'Mot de passe root', 'type' => 'password', 'required' => true, 'default' => '[[randompassword:24]]', 'help' => ''],
            ['key' => 'HOST_PORT', 'label' => 'Port hôte MySQL', 'type' => 'number', 'required' => true, 'default' => '0', 'help' => '0 = auto Docker, figé après déploiement'],
        ],
        'compose' => <<<'YAML'
services:
  db:
    image: mariadb:11.4
    container_name: mariadb-[[user]]-[[inc]]
    ports:
      - "[[HOST_PORT]]:3306"
    environment:
      MYSQL_DATABASE: "[[DB_NAME]]"
      MYSQL_USER: "[[DB_USER]]"
      MYSQL_PASSWORD: "[[DB_PASSWORD]]"
      MYSQL_ROOT_PASSWORD: "[[ROOT_PASSWORD]]"
    volumes:
      - mariadb_data:/var/lib/mysql
    restart: unless-stopped

volumes:
  mariadb_data:
YAML,
    ],
    [
        'slug' => 'redis-cache',
        'title' => 'Redis Cache',
        'description' => "Redis Alpine sans persistance disque (cache éphémère). "
            . "Utile pour tester un template minimal avec un seul service et un port personnalisable.",
        'public' => false,
        'variables' => [
            ['key' => 'HOST_PORT', 'label' => 'Port hôte', 'type' => 'number', 'required' => true, 'default' => '0', 'help' => '0 = auto Docker, figé après déploiement'],
        ],
        'compose' => <<<'YAML'
services:
  redis:
    image: redis:7-alpine
    container_name: redis-[[user]]
    ports:
      - "[[HOST_PORT]]:6379"
    command: ["redis-server", "--save", "", "--appendonly", "no"]
    restart: unless-stopped
YAML,
    ],
    [
        'slug' => 'n8n-starter',
        'title' => 'n8n Starter',
        'description' => "Automation n8n (image officielle) avec authentification basique. "
            . "Le mot de passe admin peut être un [[randompassword]]. Prévoir assez de RAM ; premier démarrage un peu long.",
        'public' => false,
        'variables' => [
            ['key' => 'HOST_PORT', 'label' => 'Port UI', 'type' => 'number', 'required' => true, 'default' => '0', 'help' => '0 = auto Docker, figé après déploiement'],
            ['key' => 'N8N_USER', 'label' => 'Utilisateur basic auth', 'type' => 'string', 'required' => true, 'default' => '[[user]]', 'help' => ''],
            ['key' => 'N8N_PASSWORD', 'label' => 'Mot de passe', 'type' => 'password', 'required' => true, 'default' => '[[randompassword:16]]', 'help' => ''],
            ['key' => 'TZ', 'label' => 'Timezone', 'type' => 'string', 'required' => true, 'default' => 'Europe/Paris', 'help' => ''],
        ],
        'compose' => <<<'YAML'
services:
  n8n:
    image: n8nio/n8n:latest
    container_name: n8n-[[user]]
    ports:
      - "[[HOST_PORT]]:5678"
    environment:
      N8N_BASIC_AUTH_ACTIVE: "true"
      N8N_BASIC_AUTH_USER: "[[N8N_USER]]"
      N8N_BASIC_AUTH_PASSWORD: "[[N8N_PASSWORD]]"
      GENERIC_TIMEZONE: "[[TZ]]"
      TZ: "[[TZ]]"
    volumes:
      - n8n_data:/home/node/.n8n
    restart: unless-stopped

volumes:
  n8n_data:
YAML,
    ],
];

$created = 0;
$updated = 0;
foreach ($examples as $ex) {
    $existing = $repo->getTemplateBySlug($ex['slug']);
    if ($existing) {
        $repo->updateTemplate(
            (int) $existing['id'],
            $ex['slug'],
            $ex['title'],
            $ex['description'],
            $ex['compose'],
            $ex['variables'],
            !empty($ex['public']),
        );
        echo "upd   {$ex['slug']} (id={$existing['id']})\n";
        $updated++;
        continue;
    }
    $row = $repo->createTemplate(
        $ex['slug'],
        $ex['title'],
        $ex['description'],
        $ex['compose'],
        $ex['variables'],
        $ownerId,
        $ownerUsername,
        !empty($ex['public']),
    );
    echo "ok    {$ex['slug']} → id={$row['id']}\n";
    $created++;
}

echo "\nDone: {$created} créés, {$updated} mis à jour (owner=@{$ownerUsername}).\n";
