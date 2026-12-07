# WharfMaster — Documentation

Guide d’utilisation de la console et de l’**API HTTP**. Version applicative : **2.6.8**.

| | |
|---|---|
| Console | `/app` |
| API | `/api` |
| DocumentRoot | `public/` uniquement |
| Santé | `GET /api/health` |
| Vitrine | `/` (site public) |
| Dépôt | https://github.com/mike37510/WharfMaster |

---

## 1. Présentation

**WharfMaster** est une interface web de gestion Docker (standalone Compose + multi-nœuds) :

- conteneurs, images, volumes, réseaux ;
- stacks Compose (nœud local **et** agents distants) ;
- **templates Compose** (privé / partagé / toute l’infra, variables `[[…]]`, duplication, historique de versions, aperçu rendu) ;
- registres (Docker Hub / Registry V2) ;
- multi-utilisateurs (ownership SQLite `docker_resource_owners` + projets Compose) + **partages** de ressources ;
- **aide contextuelle** (`?` sur chaque page) ;
- **équipes**, **ACL par nœud**, **SSO AD/LDAP** ;
- **scheduler** (start / stop / restart de stacks) ;
- **scan CVE Trivy** (pastilles Images, cache 24 h, conservation du dernier résultat si Trivy KO) ;
- **indicateurs de mise à jour** d’images (stacks & conteneurs) avec **mise à jour en un clic** ;
- **métriques** CPU / RAM / disque·réseau (jauges + courbes) avec **navigation sur toute la rétention** ;
- **topologie** réseau (détail conteneur / stack) avec volumes montés sur chaque carte ;
- **backup** ZIP + **analyse guidée** d’archive avant restauration manuelle ;
- suite **Tests** admin (`#settings/tests`) : smoke exhaustif (users, équipes, registres, Docker/stack sur tous les nœuds, schedules, CVE, backup) ;
- API compatible **Portainer CE** + extensions WharfMaster.

Licence : **MIT**.

---

## 2. Architecture

```
Navigateur (/app)
    │  HTTPS + JWT
    ▼
Principal (PHP/Apache + SQLite)
    ├── Docker local (unix socket)
    └── Agents distants (HTTPS + Bearer NODE_SECRET)
            └── docker compose / API Engine sur le nœud
```

| Composant | Rôle |
|-----------|------|
| Principal | UI, auth, validation Compose, miroir YAML, proxy Docker |
| Agent | Proxy Engine + API `/compose/*` sur chaque hôte distant |
| SQLite `var/` | utilisateurs, endpoints, stacks, registres, shares, métriques, audit |

Les stacks distantes : le principal **valide** (`ComposePolicy` + `docker compose config`) et **stocke un miroir** ; le déploiement réel (`up` / `down` / start / stop) est délégué à l’agent.

DocumentRoot = **`public/`** uniquement (`src/`, `config/`, `var/`, `agent/` hors webroot). Front controller : `public/index.php`.

---

## 3. Console

### Connexion

1. Ouvrir `/app`.
2. Premier démarrage : créer l’admin (mot de passe ≥ 10 caractères, lettre + chiffre).
3. Ensuite : utilisateur / mot de passe → JWT (navigateur).

### Navigation

| Menu | Contenu |
|------|---------|
| Tableau de bord | Stats **du user connecté**, ressources hôte (courbes navigables), activité, prune (admin) |
| Stacks | Compose : déployer, start/stop/restart, conteneurs liés, topologie, schedules, MàJ images |
| Conteneurs | CRUD, logs, console, inspect, stats, topologie, MàJ image ; admin = aussi hors WharfMaster |
| Volumes | Named + binds, explorateur de fichiers |
| Images | Liste, pull, build, pastilles CVE + usage |
| Réseaux | Liste, création, schéma d’usage |
| Templates | Catalogue Compose (privé / partagé / infra), versions, duplication, déploiement → stack |
| Journaux | Audit applicatif |
| Paramètres | Général, Auth LDAP, Registres, Nœuds, Users, Équipes, Tests |
| Documentation | Ce guide |

Sur chaque page : bouton discret **`?`** → aide contextuelle.  
La version affichée dans la barre latérale est lue dynamiquement via `/api/status`.

#### Paramètres

| Sous-menu | Contenu |
|-----------|---------|
| Général | URL WharfMaster + hôte des ports, métriques, Trivy, backup ZIP + **analyse d’archive** (thème via le bouton header) |
| Authentification | Active Directory / LDAP |
| Registres | Hub / Registry V2 |
| Nœuds | Agents : commande / pack ZIP, ping, ACL, pin TLS |
| Utilisateurs | Comptes locaux |
| Équipes | Groupes + membres (+ mapping AD) |
| Tests | Suite smoke exhaustive (`#settings/tests`) + export JSON / KO (.md) / copie presse-papiers pour correction |

### Sélecteur de nœud

En haut à droite : nœud local, agent, ou **Tous les nœuds** (agrégat surtout en **lecture**). Les écritures Docker demandent un nœud précis ; les actions **stack** passent par l’id de stack (nœud d’origine).

### Tableau de bord

- Cartes stats (conteneurs / images / volumes / réseaux) **limitées aux ressources du user** (`scope=mine`, y compris pour un admin) + sparklines cliquables → modal métrique détaillée.
- Séries métriques stockées par scope user (`ep:{id}:u:{uid}` / `all:u:{uid}`).
- **Ressources hôte** : jauges CPU / RAM / disque + courbes historiques.
- Navigation temporelle commune (**← Préc.** / **Maintenant** / **Suiv. →**, chips de fenêtre) sur toute la **rétention** (défaut 90 j ; fenêtre glissante configurable, défaut 72 h / 2 j).
- En fenêtre historique, le live n’écrase pas les courbes ; **Maintenant** revient au présent.

### Conteneurs & isolation

- Ownership des ressources Docker en base SQLite (`docker_resource_owners`) ; stacks via `created_by` + label Compose `com.docker.compose.project`.
- **Utilisateur** : ne voit que ses conteneurs / partages / stacks.
- **Administrateur** : sur la page Conteneurs, voit **aussi** les conteneurs démarrés hors WharfMaster (`docker run`, Compose CLI…).
- Le dashboard admin reste volontairement **personnel** (pas le global du nœud).

### Stacks

- Créer / éditer le YAML + variables `.env` ; option **Pull images** au déploiement.
- Fiche stack : barre d’actions complète (démarrer, arrêter, redémarrer, éditeur, partager, pull+redéployer, supprimer).
- Boutons **start / stop / restart** grisés selon l’état (déjà démarrée / déjà arrêtée).
- Section **Conteneurs** : services Compose du projet (`com.docker.compose.project`) avec start / stop / restart (idem grisés selon l’état).
- **Topologie** : schéma réseau (hub = réseau, cartes = conteneurs) avec **volumes / binds** montés sur chaque carte ; clic volume nommé → page Volumes.
- **Planifications** : cron convivial (tous les jours, lun–ven, hebdo, horaire) → start / stop / restart.
- Pastille **Images** (vert = à jour, orange = MàJ) : **clic orange** → confirmation → pull + redéploiement Compose.
- Colonne **Créé** (date) dans la liste.

### Conteneurs

- Colonnes liste : **Nom → État → Image → Ports → Créé → Actions**.
- Actions liste : start / stop / restart, pastille charge (vert / orange ≥ 65 % / rouge ≥ 85 %, refresh ~10 s sur la page visible), logs / console / inspect / partager (menu …).
- Boutons **inapplicables grisés** : Démarrer si déjà running ; Arrêter / Redémarrer / Console / Stats si déjà arrêté (tooltip explicatif).
- Modal **Ressources** : jauges live + courbes historiques, **même navigation temporelle** que le dashboard (rétention / fenêtres).
- **Topologie** : réseaux attachés + volumes montés par conteneur (comme sur la fiche stack).
- Pastille **MàJ** : clic orange → si le conteneur appartient à une stack Compose, upgrade de la **stack** ; sinon pull + recreate du conteneur.

### Images / CVE

- À l’ouverture de **Images** : affichage immédiat des scans en cache, puis ensure soft pour les pastilles manquantes uniquement.
- Pastilles **CVE OK** / C·H·M ; cache **24 h** (aligné sur la vérif. MàJ images).
- Si Trivy est indisponible ou échoue : le **dernier scan connu** est conservé (pas d’effacement flash des pastilles).
- Pull Hub / registre, build Dockerfile, usage par conteneurs.
- Interrupteur global Trivy : Paramètres → Général. L’avis à la création (`advise`) est **non bloquant**.

### Volumes & réseaux

- Volumes named + **binds** (sync depuis Compose et, pour les **admins**, depuis les `Mounts` des conteneurs démarrés hors app).
- Explorateur de fichiers sur volume.
- Réseaux : usage / schéma IP·ports (hub + conteneurs) ; partage possible.
- Vitrine publique `/` : **thème clair**.

### Partages

Un utilisateur peut **partager** stack / conteneur / volume / réseau avec un autre (indépendant des ACL nœuds). Partager une stack **cascade** vers les ressources Compose du même projet. Bouton Partager dans les actions.

### Agents (Paramètres → Nœuds)

1. **Ajouter un nœud** → IP + nom → générer la **commande** ou télécharger le **pack ZIP**.
2. Exécuter sur la machine distante (`--advertise https://…` obligatoire).
3. Empreinte TLS **épinglée** (badge `pin …`).
4. **Accès** : user ou équipe → `lecture` / `opération` / `admin nœud`.
5. Ping, activer / désactiver, délier, éditer nom / URL.

---

## 4. Installation (rappel)

### Docker Compose (recommandé)

```bash
git clone https://github.com/mike37510/WharfMaster.git
cd WharfMaster
export DOCKER_GID=$(stat -c '%g' /var/run/docker.sock 2>/dev/null || echo 999)
docker compose up -d --build
# → http://localhost:9000/app
```

Données : volume `wharfmaster-data` → `var/`. Après clone / upgrade front : `npm install && npm run build`.

Migration legacy (ancienne base `portainer.sqlite` / ancienne arborescence) :

```bash
php bin/migrate-legacy.php
```

### Apache sur l’hôte

Prérequis : PHP 8.2+, Apache (`mod_rewrite`, `AllowOverride All`), socket Docker, `docker` + Compose.  
`DocumentRoot` = **`public/`**. Voir `docker/apache-vhost.conf` et `README.md`.

```bash
php bin/init.php
chown -R www-data:www-data var && chmod 700 var
```

Variables utiles :

```bash
export DOCKER_SOCKET=/var/run/docker.sock
export WM_MASTER_KEY='…'          # chiffrement mots de passe registres
export WHARFMASTER_AGENT_IMAGE=ghcr.io/mike37510/wharfmaster-agent:2.6.0
```

Backup admin :

```bash
curl -fsS -H "Authorization: Bearer $TOKEN" -o backup.zip https://SERVEUR/api/backup
# Analyser une archive (multipart field "backup") sans restaurer :
curl -fsS -H "Authorization: Bearer $TOKEN" -F "backup=@backup.zip" \
  https://SERVEUR/api/backup/inspect
# Restauration : suivre RESTORE.md (console Paramètres → analyse guidée, pas de restore one-click)
```

---

## 5. API — conventions

### Base URL

```
https://votre-serveur/api
```

### Authentification

1. **JWT** — `Authorization: Bearer <jwt>`
2. **Clé API** — `X-API-Key: ptr_<48 hex>`  
   Générée depuis **Profil** (avatar en haut à droite) ou `POST /api/users/{id}/tokens`.  
   La clé agit avec les **droits du propriétaire** (rôle, ACL, partages).

### Format

- JSON : `Content-Type: application/json`
- Erreurs : `{ "message": "…" }` + code HTTP
- Alignement **Portainer CE** sur de nombreux chemins
- Extensions WharfMaster additives : `/api/topology`, `/api/acls`, `/api/shares`, `/api/schedules`, `/api/metrics/*`, diagnostics, scans Trivy, updates d’images, etc.

### Exemple de session

```bash
TOKEN=$(curl -fsS -X POST https://SERVEUR/api/auth \
  -H 'Content-Type: application/json' \
  -d '{"Username":"admin","Password":"VotreMotDePasse1"}' \
  | jq -r .jwt)

curl -fsS https://SERVEUR/api/users/me -H "Authorization: Bearer $TOKEN"
curl -fsS https://SERVEUR/api/health
```

### Console interactive (WebSocket)

1. `POST /api/endpoints/{id}/containers/{cid}/console` avec `{ "shell": "/bin/sh" }` → `{ Id, Token }`
2. Ouvrir `wss://SERVEUR/api/websocket/exec?id=<Id>&endpointId=<id>&token=<Token>`
3. Flux TTY bidirectionnel (stdin/stdout) ; resize via `POST …/console/{Id}/resize?h=&w=`

Le reverse-proxy (npmplus, nginx, Traefik…) doit transmettre `Upgrade` et `Connection` sur `/api/websocket/`.

---

## 6. API — publics / système

| Méthode | Chemin | Auth | Description |
|---------|--------|------|-------------|
| GET | `/api/status` | non | Version + InstanceID |
| GET | `/api/system/status` | non | Alias status |
| GET | `/api/system/version` | non | Version + image agent |
| GET | `/api/health` | non | Checks docker / compose / data / sqlite |
| GET | `/api/system/diagnostics` | admin | Diagnostics détaillés |
| GET | `/api/system/app-update` | user | Vérifie une release GitHub plus récente (cache ~6 h) ; champs `UpdateAvailable`, `Latest`, `ReleaseUrl` |
| GET | `/api/users/admin/check` | non | `{ "adminInit": true\|false }` |
| POST | `/api/users/admin/init` | non* | Premier admin |
| POST | `/api/auth` | non | Login → `{ jwt }` |
| POST | `/api/nodes/join` | token wmj_ | Enrôlement agent |
| GET | `/api/metrics/history?scope=&hours=&until=&points=` | user | Historique courbes (fenêtre + pagination rétention) |
| POST | `/api/metrics/sample` | user | Échantillon (CPU/RAM/…) |

`scope` métriques : `ep:{id}`, `all`, ou `ctr:{ep}:{containerId}`.  
`until` (unix) : fin de fenêtre pour se déplacer dans la rétention ; omis = maintenant.  
`hours` : longueur de fenêtre (plafonnée à `rétention × 24`).

---

## 7. API — utilisateurs, paramètres, audit

| Méthode | Chemin | Rôle | Description |
|---------|--------|------|-------------|
| GET | `/api/users/me` | user | Profil |
| GET/POST | `/api/users` | admin | Liste / créer |
| PUT | `/api/users/{id}/passwd` | self/admin | Mot de passe |
| DELETE | `/api/users/{id}` | admin | Supprimer |
| GET | `/api/users/{id}/tokens` | self/admin | Lister les clés API |
| POST | `/api/users/{id}/tokens` | self/admin | Créer une clé (`password` + `description`) → `rawAPIKey` une fois |
| DELETE | `/api/users/{id}/tokens/{tid}` | self/admin | Révoquer une clé |
| GET/PUT | `/api/settings` | user / admin | PublicURL (WharfMaster), PortsHostURL (ports), métriques, LDAP, Trivy… |
| GET | `/api/backup` | admin | ZIP (`?format=sqlite` = base seule) |
| POST | `/api/backup/inspect` | admin | Analyse ZIP uploadé (`multipart` champ `backup`) → manifeste / erreurs / warnings / `RESTORE.md` |
| GET | `/api/audit` | user | Journaux |
| GET | `/api/system/host` | user | Ressources hôte |

---

## 8. API — nœuds, équipes, ACL, partages

| Méthode | Chemin | Description |
|---------|--------|-------------|
| GET | `/api/endpoints` | Liste (+ `AccessRole`) |
| GET/PUT | `/api/endpoints/{id}` | Détail / policies CE |
| GET | `/api/topology` | Graphe d’infra agrégé (nœuds, stacks, réseaux, volumes, conteneurs, liens) — `endpointId`, `scope=mine`, `includeStopped=1` |
| GET | `/api/nodes` | Liste enrichie (admin) |
| POST | `/api/nodes/join-token` | Commande + token |
| GET/POST | `/api/nodes/agent-bundle` | Pack ZIP agent |
| POST | `/api/nodes/{id}/ping` | Ping + refresh TLS |
| GET/POST/DELETE | `/api/acls` | ACL nœud user/équipe |
| GET/POST/DELETE | `/api/shares` | Partages ressources |
| GET/POST | `/api/teams` | Équipes (`?detail=1`) |
| POST/DELETE | `/api/teams/{id}/members…` | Membres |

### Partages

```http
POST /api/shares
{ "ResourceType": "stack|container|volume|network", "ResourceKey": "…", "ToUserId": 2 }
```

Une stack partagée donne accès aux conteneurs / volumes / réseaux Compose du même projet.

### Topologie — `GET /api/topology`

Endpoint **extension WharfMaster** (hors contrat Portainer CE). Agrège nœuds, stacks Compose, réseaux / volumes Docker, conteneurs et relations en **un seul JSON** (console `#topology`, automatisation).

#### Auth

Comme le reste de l’API authentifiée :

- `Authorization: Bearer <jwt>` (via `POST /api/auth`)
- ou `X-API-Key: ptr_<48 hex>` (Profil → clés API)

Les **ACL nœud**, l’ownership SQLite et les **partages** s’appliquent comme pour les listes Docker / stacks. Un user non-admin ne voit que ses ressources (et celles partagées).

#### Query string

| Paramètre | Défaut | Description |
|-----------|--------|-------------|
| `endpointId` | *(tous)* | Limite à un nœud (`Id` Portainer / WharfMaster). Absent ou `0` = tous les nœuds accessibles. |
| `scope` | *(vide)* | `mine` : force le filtre propriétaire **même pour un admin** (comme le dashboard). |
| `includeStopped` | `1` | `1` / `true` : inclut les conteneurs arrêtés. `0` / `false` / `no` : uniquement `running`. |

#### Exemple

```bash
# Toute l’infra visible par la clé API
curl -fsS -H "X-API-Key: $API_KEY" \
  "https://SERVEUR/api/topology" | jq '{endpoints, stacks: (.stacks|length), containers: (.containers|length)}'

# Un nœud, conteneurs running uniquement
curl -fsS -H "Authorization: Bearer $TOKEN" \
  "https://SERVEUR/api/topology?endpointId=1&includeStopped=0"

# Scope personnel (admin inclus)
curl -fsS -H "X-API-Key: $API_KEY" \
  "https://SERVEUR/api/topology?scope=mine"
```

#### Réponse `200`

```json
{
  "generatedAt": "2026-12-05T16:20:00+00:00",
  "endpoints": [
    { "id": 1, "name": "local", "kind": "local", "status": 1 }
  ],
  "stacks": [
    { "id": 12, "name": "webapp", "endpointId": 1, "status": 1 }
  ],
  "networks": [
    {
      "id": "a1b2c3…",
      "name": "webapp_default",
      "endpointId": 1,
      "driver": "bridge",
      "subnet": "172.18.0.0/16",
      "gateway": "172.18.0.1"
    }
  ],
  "containers": [
    {
      "id": "f0e1d2…",
      "name": "webapp-nginx-1",
      "endpointId": 1,
      "state": "running",
      "image": "nginx:alpine",
      "stackName": "webapp",
      "networks": [
        { "id": "a1b2c3…", "name": "webapp_default", "ip": "172.18.0.2" }
      ],
      "ports": [
        { "public": 8080, "private": 80, "type": "tcp", "ip": "0.0.0.0" }
      ],
      "volumes": [
        { "source": "/data", "destination": "/usr/share/nginx/html", "type": "bind" }
      ]
    }
  ],
  "links": [
    { "type": "endpoint_stack", "from": "e:1", "to": "s:12" },
    { "type": "stack_container", "from": "s:12", "to": "c:f0e1d2…" },
    { "type": "container_network", "from": "c:f0e1d2…", "to": "n:a1b2c3…" }
  ]
}
```

#### Champs

| Champ | Type | Description |
|-------|------|-------------|
| `generatedAt` | string | Horodatage ISO-8601 (UTC) de la génération |
| `endpoints[]` | array | Nœuds Docker accessibles |
| `endpoints[].id` | int | Id endpoint WharfMaster |
| `endpoints[].name` | string | Nom affiché (`node_name` / `name`) |
| `endpoints[].kind` | string | `local` ou `agent` |
| `endpoints[].status` | int | `1` = joignable (ping OK), `2` = down / désactivé |
| `stacks[]` | array | Stacks Compose enregistrées |
| `stacks[].id` | int | Id stack |
| `stacks[].name` | string | Nom projet Compose |
| `stacks[].endpointId` | int | Nœud de déploiement |
| `stacks[].status` | int | Statut stack WharfMaster (`1` active, `2` stopped, …) |
| `networks[]` | array | Réseaux Engine (filtrés ownership si non-admin / `scope=mine`) |
| `networks[].id` | string | Id réseau Docker |
| `networks[].name` | string | Nom |
| `networks[].endpointId` | int | Nœud |
| `networks[].driver` | string | Ex. `bridge`, `overlay` |
| `networks[].subnet` | string | Premier subnet IPAM (peut être vide) |
| `networks[].gateway` | string | Gateway IPAM (peut être vide) |
| `containers[]` | array | Conteneurs (liste Engine + labels Compose) |
| `containers[].id` | string | Id conteneur Docker (complet) |
| `containers[].name` | string | Nom sans `/` initial |
| `containers[].endpointId` | int | Nœud |
| `containers[].state` | string | Ex. `running`, `exited` |
| `containers[].image` | string | Image / tag |
| `containers[].stackName` | string\|null | Label `com.docker.compose.project` si présent |
| `containers[].networks[]` | array | Attachments : `{ id, name, ip }` |
| `containers[].ports[]` | array | `{ public, private, type, ip }` — `public` peut être `null` |
| `containers[].volumes[]` | array | Mounts : `{ source, destination, type, name?, rw }` |
| `volumes[]` | array | Volumes Docker **nommés** montés par au moins un conteneur listé |
| `volumes[].id` | string | Id stable `v:{endpointId}:{name}` |
| `volumes[].name` | string | Nom volume Engine |
| `volumes[].endpointId` | int | Nœud |
| `volumes[].driver` | string | Ex. `local` |
| `volumes[].mountpoint` | string | Chemin hôte si connu |
| `links[]` | array | Arêtes du graphe |

#### Types de `links[]`

| `type` | `from` | `to` | Signification |
|--------|--------|------|----------------|
| `endpoint_stack` | `e:{endpointId}` | `s:{stackId}` | Stack déployée sur ce nœud |
| `stack_container` | `s:{stackId}` | `c:{containerId}` | Conteneur appartenant au projet Compose |
| `container_network` | `c:{containerId}` | `n:{networkId}` | Conteneur attaché à ce réseau |
| `container_volume` | `c:{containerId}` | `v:{endpointId}:{name}` | Volume nommé monté (`destination`, `rw` optionnels) |

Préfixes d’identifiants stables : `e:` nœud, `s:` stack, `c:` conteneur, `n:` réseau, `v:` volume.

#### Codes d’erreur

| HTTP | Cas |
|------|-----|
| `401` | Pas de JWT / clé, ou clé invalide |
| `403` | `endpointId` demandé sans ACL / partage sur ce nœud |
| `404` | `endpointId` inconnu |

Un nœud **injoignable** reste listé dans `endpoints` avec `status: 2` ; ses `networks` / `containers` sont omis (pas d’erreur globale).

#### Notes d’implémentation

- Pas d’équivalent Portainer CE : chemin **WharfMaster-only**.
- Assemblage serveur (évite N appels client : endpoints + stacks + `containers/json` + `networks`).
- Les réseaux système `none` / `host` non utilisés sont en général exclus ; `bridge` n’apparaît que s’il est attaché ou seul réseau utile.
- Lien stack ↔ conteneur : via label Compose `com.docker.compose.project` = `stacks[].name` sur le même `endpointId`.
- API stable côté contrat ; pas encore branchée dans la console SPA.

---

## 9. API — proxy Docker

```http
{METHOD} /api/endpoints/{endpointId}/docker/{chemin Engine}
Authorization: Bearer …
```

Exemples : `/containers/json?all=true`, `/containers/{id}/start|stop`, `/images/json`, prune, etc. Sur agent : vérification de l’empreinte TLS épinglée.

### Helpers WharfMaster

| Méthode | Chemin | Description |
|---------|--------|-------------|
| GET | `/api/endpoints/{id}/containers/{cid}/logs` | Logs |
| POST | `/api/endpoints/{id}/containers/{cid}/exec` | Exec one-shot (JSON) |
| POST | `/api/endpoints/{id}/containers/{cid}/console` | Session TTY → `{ Id, Token }` |
| POST | `/api/endpoints/{id}/console/{eid}/resize` | Resize TTY (`h`, `w`) |
| WS | `/api/websocket/exec?id=&endpointId=&token=` | Attach interactif (hijack Docker) |
| GET | `/api/endpoints/{id}/containers/updates` | Statuts MàJ images (liste) |
| GET | `/api/endpoints/{id}/containers/{cid}/updates` | Statut MàJ d’un conteneur |
| POST | `/api/endpoints/{id}/containers/{cid}/update` | Pull + recreate |
| GET | `/api/images/search?q=` | Recherche Hub |
| POST | `/api/images/build` | Build |
| GET/POST | `/api/endpoints/{id}/images/scans…` | CVE Trivy |
| GET | `/api/volumes/{name}/browse` | Explorateur |
| GET | `/api/bind-volumes` | Binds déclarés |

---

## 10. API — stacks Compose

| Méthode | Chemin | Description |
|---------|--------|-------------|
| GET | `/api/stacks?endpointId=` | Liste |
| POST | `/api/stacks/create/standalone/string?endpointId=` | Créer + déployer (`PullImages` optionnel) |
| GET | `/api/stacks/{id}` | Métadonnées |
| GET | `/api/stacks/{id}/file` | YAML miroir |
| PUT | `/api/stacks/{id}` | MAJ + `up` (`PullImages`, `prune`) |
| POST | `/api/stacks/{id}/start\|stop\|restart` | Lifecycle |
| DELETE | `/api/stacks/{id}` | `down` + purge |
| GET | `/api/stacks/updates` | Statuts MàJ images (toutes stacks du nœud) |
| GET | `/api/stacks/{id}/updates` | Détail MàJ par service |

Création :

```bash
curl -fsS -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  "$BASE/api/stacks/create/standalone/string?endpointId=1" \
  -d '{
    "Name": "demo",
    "StackFileContent": "services:\n  web:\n    image: nginx:alpine\n",
    "Env": [],
    "PullImages": true
  }'
```

---

## 11. API — templates Compose

Catalogue de stacks Compose prêts à déployer (`#templates`, menu sous **Réseaux**). Titre, slug, description (≥ 20 car.) et auteur obligatoires.  
Visibilité : **privé** (défaut), **partagé** (users / équipes), ou **toute l’infra** (`IsPublic`).

| Méthode | Chemin | Description |
|---------|--------|-------------|
| GET | `/api/templates?filter=` | Liste visibles (`mine` / `public` / `shared` / vide) |
| GET | `/api/templates/official` | Liste depuis le **cache local** (+ `NeedsSync` / sync fond si > 24 h) |
| POST | `/api/templates/official/sync` | Démarre une sync Git en arrière-plan (non bloquant) |
| GET | `/api/templates/official/{slug}` | Détail depuis le cache (fallback réseau si manquant) |
| POST | `/api/templates/official/{slug}/deploy` | Déploie depuis le cache / fallback |
| POST | `/api/templates/official/{slug}/duplicate` | Copie locale privée |
| POST | `/api/templates` | Créer (`Title`, `Slug`, `Description`, `ComposeYaml`, `Variables`, `IsPublic`) |
| GET | `/api/templates/{id}` | Détail + schéma variables |
| PUT | `/api/templates/{id}` | Modifier (owner / admin) — snapshot version automatique |
| DELETE | `/api/templates/{id}` | Supprimer |
| POST | `/api/templates/{id}/duplicate` | Dupliquer (copie privée, slug `-copy`) |
| GET | `/api/templates/{id}/versions` | Historique des snapshots |
| POST | `/api/templates/{id}/versions/{vid}/restore` | Restaurer une version (owner / admin) |
| POST | `/api/templates/{id}/deploy?endpointId=` | Résoudre `[[…]]` + créer stack (`FromAppTemplate`) |
| GET/POST | `/api/templates/{id}/shares` | Partages user / team |
| DELETE | `/api/templates/{id}/shares/{sid}` | Retirer un partage |

Built-ins : `[[user]]` / `[[username]]`, `[[userid]]`, `[[uuid]]`, `[[date]]`, `[[timestamp]]`, `[[randompassword]]` / `[[randompassword:N]]`, `[[inc]]` / `[[inc:ns]]`.

UI éditeur : **Détecter depuis le YAML**, **aperçu rendu**, validation pédagogique (section `services:`, variables manquantes / inutilisées).  
Ports : `0:80` (ou variable `HOST_PORT=0`) publie un port dynamique Docker ; après create/update stack ou déploiement template, WharfMaster **fige** le port réel dans le Compose + `.env` (`PinnedPorts` dans la réponse).

Déploiement :

```bash
curl -fsS -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  "$BASE/api/templates/1/deploy?endpointId=1" \
  -d '{
    "Name": "",
    "Values": { "APP_NAME": "blog", "APP_PASSWORD": "" },
    "PullImages": true
  }'
```

---

## 12. API — registres

| Méthode | Chemin | Description |
|---------|--------|-------------|
| GET/POST | `/api/registries` | Liste / créer |
| GET/PUT/DELETE | `/api/registries/{id}` | CRUD |
| GET | `/api/registries/{id}/ping` | Test |
| GET | `/api/registries/{id}/repositories` | Dépôts |
| GET | `/api/registries/{id}/tags` | Tags |
| POST | `/api/registries/{id}/pull` | Pull |

Secrets chiffrés (`enc:v1:…`) ; la liste n’expose pas le mot de passe.

---

## 13. API — schedules & CVE

| Méthode | Chemin | Description |
|---------|--------|-------------|
| GET | `/api/schedules` | Liste (`?stackId=` / `?endpointId=`) |
| POST | `/api/schedules` | Créer (`Action` start\|stop\|restart, `Cron` 5 champs) |
| PUT/DELETE | `/api/schedules/{id}` | MAJ / supprimer |
| POST | `/api/schedules/{id}/run` | Exécuter maintenant |
| POST | `/api/schedules/run-due` | Sidecar admin : due now |
| GET/POST | `/api/endpoints/{id}/images/scan…` | Scans Trivy |
| POST | `/api/endpoints/{id}/images/scans/ensure` | Scan auto liste |
| POST | `/api/endpoints/{id}/images/advise` | Avis soft (jamais bloquant) |

Si `TrivyEnabled=false` : advise → `Worst=disabled` ; scan manuel → 403.

---

## 14. Agent distant

Image : `ghcr.io/mike37510/wharfmaster-agent:2.6.0` (ou `WHARFMASTER_AGENT_IMAGE`).

| Chemin agent | Description |
|--------------|-------------|
| `GET /health` | Docker + compose + TLS |
| `*` `/docker/…` | Proxy Engine |
| `POST /compose/up\|down\|start\|stop\|restart\|config` | Compose |
| `GET /compose/file?name=` | YAML distant |
| `POST /scan/image` | Trivy local |

```bash
curl -fsSL https://SERVEUR/agent/install.sh | sh -s -- \
  --url https://SERVEUR \
  --token wmj_… \
  --advertise https://IP:9001 \
  --name mon-noeud \
  --image ghcr.io/mike37510/wharfmaster-agent:2.6.0
```

Pack ZIP : Paramètres → Nœuds → bundle (Dockerfile, sources, `deploy.sh`, `.env`).

---

## 15. Sécurité (points clés)

- Non-admin : pas de privileged / bind hôte / docker.sock / network|pid host ; Compose validé résolu.
- ACL nœud : `read` / `operate` / `admin` (user ou équipe) ; admins globaux toujours OK.
- Partages = exception explicite ressource par ressource (en plus des ACL).
- Rate-limit login / join ; JWT TTL 4 h ; rôle relu en base.
- TLS agent : empreinte SHA-256 ; refresh pin si `/health` Bearer OK.
- DocumentRoot = `public/` uniquement.

---

## 16. Limites connues

- **Tous les nœuds** : agrégation surtout en lecture pour Docker.
- Pas de placement multi-nœud d’une même stack.
- Pas de sync si édition manuelle des fichiers sur l’agent.
- Console interactive via WebSocket (`/api/websocket/exec`) — le reverse-proxy frontal doit laisser passer `Upgrade` / `Connection`.
- Swarm / secrets Engine / plugins : bloqués au proxy.
- Pas de Kubernetes / Edge / NAT-tunnel ; l’agent doit être joignable depuis le principal.
- Pas de SSO OIDC/SAML (LDAP/AD uniquement).
- Backup = téléchargement ; restore manuel (`RESTORE.md`).
- Templates Compose natifs + catalogue Git officiel (`wharfmaster-templates`) ; pas d’import catalogue Portainer App Templates.
- Scan CVE dépend de Trivy ; désactivable sans bloquer les déploiements (dernier scan conservé si Trivy KO).

---

## 17. Fichiers utiles

| Fichier | Rôle |
|---------|------|
| `README.md` | Install & overview |
| `CHANGELOG.md` | Historique versions |
| `SECURITY.md` | Durcissement |
| `docs/DOCUMENTATION.md` | Ce guide (`/docs/…` en console) |
| `config/app.php` | Config lecture seule |
| `bin/init.php` / `bin/migrate-legacy.php` | Init / migration |
| `public/index.php` | Front controller |
| `agent/install.sh` | Installer un nœud |
| `package.json` | `npm run build` → `public/assets/js/app.js` |

Pour toute évolution API, privilégier la compatibilité Portainer CE lorsque c’est pertinent, et documenter les extensions WharfMaster ici.
