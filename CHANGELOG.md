# Changelog

Toutes les dates sont en UTC+1.

## Unreleased

## [2.6.8] — 2026-05-07

### Ajouté
- Templates **Officiels** : catalogue Git [`mike37510/wharfmaster-templates`](https://github.com/mike37510/wharfmaster-templates)
- Miroir local + **sync arrière-plan ~24 h** (n’bloque pas l’UI) ; lecture depuis le cache
- Dupliquer un officiel → copie locale éditable
- UI : bascule claire **Mes templates** / **Catalogue communautaire**
- Versions catalogue = versions des apps (ex. WordPress 6.7 + MariaDB 11.4), pas un faux `1.0.0`

### Docs
- README + DOCUMENTATION alignés sur 2.6.8

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.6.0`** (inchangé)

## [2.6.7] — 2026-12-06

### Ajouté
- Indicateur **MAJ** à côté de la version (logo) quand une release GitHub plus récente est disponible (`GET /api/system/app-update`, cache ~6 h)

### Docs
- README + DOCUMENTATION alignés sur 2.6.7

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.6.0`** (inchangé)

## [2.6.6] — 2026-12-06

### Ajouté
- Stacks / Conteneurs : colonnes triables **Image** (nom) et **MAJ** (à mettre à jour / à jour)

### Docs
- README + DOCUMENTATION alignés sur 2.6.6

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.6.0`** (inchangé)

## [2.6.5] — 2026-12-06

### Ajouté
- Stacks / Conteneurs : **mise à jour d’images en masse** (sélection + bouton « Mettre à jour »)
- File d’attente séquentielle avec **barre de progression**, dédup des stacks Compose, résumé OK / erreurs

### Docs
- README + DOCUMENTATION alignés sur 2.6.5

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.6.0`** (inchangé)

## [2.6.4] — 2026-12-06

### Ajouté
- Topologie : mode **plein écran** (filtres + graphe uniquement ; Échap / Quitter pour sortir)

### Docs
- README + DOCUMENTATION alignés sur 2.6.4

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.6.0`** (inchangé)

## [2.6.3] — 2026-12-06

### Changé
- Topologie : **Tout déplier** ouvre toute l’arborescence (pas seulement le niveau 1)
- Topologie : liens **pointillés** = appartenance conteneur (stack / réseau / volume) dès que les nœuds sont visibles ; **plein** = arborescence — même jeu de liens avec ou sans sélection
- Topologie : zoom 3D plus progressif (molette proportionnelle, freinage à l’approche)
- Topologie : espacement renforcé après dépliage complet ; **3D** avec vrai volume (couches Z, ressorts XY)
- Topologie 3D : perfs (répulsion grille, liens métier précalculés, redraw orbit coalescé)

### Corrigé
- Topologie : associations réseau/volume manquantes hors sélection
- Topologie : case « Inclure arrêtés » retirée (toujours inclus)

### Docs
- README + DOCUMENTATION alignés sur 2.6.3

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.6.0`** (inchangé)

## [2.6.2] — 2026-12-06

### Ajouté
- Topologie : mode **3D** (orbite, zoom, auto-rotation) en plus du graphe force 2D

### Changé
- Topologie : plages de zoom 2D/3D nettement élargies
- Topologie : case **Scope personnel** réservée aux admins (les users sont déjà filtrés)
- **Déconnexion** déplacée dans le menu avatar (haut droite) avec accès Profil ; retirée de la barre latérale

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.6.0`** (inchangé)

## [2.6.1] — 2026-12-05

### Ajouté
- **Topologie globale** (`#topology`) : graphe force multi-nœuds (API `GET /api/topology`) — dépliage Stacks / Hors stack / Réseaux / Volumes, panneau détail, filtres par type + recherche nom
- **API** `GET /api/topology` : agrège nœuds, stacks, réseaux, volumes nommés, conteneurs et liens (`container_network`, `container_volume`, …) — `endpointId`, `scope=mine`, `includeStopped`
- **Sauvegardes stockées** : conserver les 10 derniers ZIP côté serveur + préparation de restauration assistée (staging / commandes) depuis Paramètres

### Changé
- Aide : boutons textuels remplacés par un `?` discret sur **toutes** les pages
- Conteneurs : un **admin** voit aussi les conteneurs démarrés hors WharfMaster (CLI / Compose externe) ; les users restent en `scope=mine`
- Paramètres backup : dates / actions des backups conservés plus lisibles

### Corrigé
- `GET /api/topology?scope=mine` : plus d’erreur 500 (`legacyOwnerFromLabels`)
- Panneau détail topologie : plus de débordement (image, ports, chips)

### Docs
- README + DOCUMENTATION alignés sur 2.6.1 (topologie UI/API, volumes dans le graphe, backup stocké)
- DOCUMENTATION : section **Topologie** — auth, query, schéma JSON, liens, erreurs

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.6.0`** (inchangé)

## [2.6.0] — 2026-12-04

### Ajouté
- Aide intégrée: modales contextuelles sur stacks, templates (variables) et sauvegarde/reprise
- Templates: historique de versions avec restauration, duplication visible, aperçu rendu des variables, retour liste après duplication+enregistrement
- Sauvegardes: analyse guidée d’un backup ZIP avant restauration avec lecture du manifeste et checklist `RESTORE.md`

### Changé
- Isolation multi-user : plus d’injection de labels `dockermanager.owner*` — ownership des conteneurs / volumes / réseaux / images en **base SQLite** (`docker_resource_owners`) ; stacks via `created_by` + label Compose `com.docker.compose.project` ; migration automatique des anciens labels à la première liste
- **Tableau de bord** : compteurs Conteneurs / Images / Volumes / Réseaux limités aux ressources du **user connecté** (`scope=mine`, y compris pour un admin) ; séries métriques / sparklines scopées par user (`ep:N:u:ID`)
- Vues Conteneurs / Images / Volumes / Réseaux: listes, compteurs et recherches alignés sur le scope du user connecté
- Navigation: entrée `Templates` déplacée sous `Réseaux`

### Corrigé
- Console : `console-ws` relancé s’il tombe (sinon Apache répond **503** / erreur WebSocket) ; message vide Stacks si mauvais nœud
- Templates: validation plus pédagogique sur YAML/variables manquantes ou non utilisées ; duplication via `iconBtn` (`data-duplicate-tpl`)
- Paramètres backup: sélecteur de fichier ZIP stylé (plus d’input natif brut)

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.6.0`**

## [2.5.1] — 2026-12-04

### Ajouté
- Templates : modal **Visibilité** en 3 modes exclusifs — aucun partage / toute l’infra / users & équipes
- Templates : case « toute l’infra » aussi à la création ; défaut = **privé**

### Changé
- Déploiement template : ouverture du modal sans hash `#…/deploy` (évite les fermetures intempestives liées à `route()`)
- Variables port : défaut forcé à **`0`** (API, UI déploiement, édition)

### Corrigé
- Modal app : clic fond ne ferme plus si le geste a commencé dans le dialogue (glissé / saisie)
- Pin ports éphémères : plus de guillemet en trop (`"32773:3306""`) qui cassait le YAML
- Badge / liste templates actualisés immédiatement après changement de visibilité (sans F5)

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.5.1`**

## [2.5.0] — 2026-12-04

### Ajouté
- **Templates Compose** : catalogue `#templates` — CRUD, slug/titre/description obligatoires, auteur toujours affiché
- Visibilité **privé / partagé (user ou équipe) / public** ; déploiement `POST /api/templates/{id}/deploy` → stack avec `FromAppTemplate`
- Variables dynamiques `[[user]]` `[[username]]` `[[userid]]` `[[uuid]]` `[[date]]` `[[timestamp]]` `[[randompassword(:N)]]` `[[inc(:ns)]]` + schéma de champs utilisateur
- Action stack **Enregistrer comme template**
- Ports `0` : Docker assigne un port libre, puis WharfMaster le **fige** dans Compose + `.env` — templates **et** stacks (create/update), réponse `PinnedPorts`

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.5.0`**

## [2.4.0] — 2026-11-16

### Corrigé
- Détection MàJ images : compare le **digest réellement monté** par le conteneur (`Image` / `ImageID`), pas seulement le tag local `*:latest` (qui pouvait déjà pointer vers un build plus récent → faux « à jour »)

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.4.0`**

## [2.3.9] — 2026-11-16

### Corrigé
- Mise à jour image conteneur : `HostConfig.LogConfig.Config` vide (`{}` → `[]` en PHP) n’est plus rejeté par Docker
- Après MàJ image : rechargement de la liste avec le **nouvel** ID (plus de « No such container » sur l’ancien)
- Après MàJ / liste conteneurs : plus d’affichage `sha256:…` à la place du nom — recreation avec ref nommée (RepoTags / labels) + résolution d’affichage

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.9`**

## [2.3.8] — 2026-11-16

### Ajouté
- **Paramètres → Tests** (`#settings/tests`) : suite smoke exhaustive — liens, APIs publiques/lecture, users+tokens, équipes+ACL, registres, Dockerfile/build, et **par nœud** : image, volume (browse/write), réseau, bind-volume, conteneur (logs/exec/stop/restart), partages, stack (update/restart/export/schedule), CVE soft, backup
- Tests : **Exporter JSON** / **Exporter KO (.md)** / **Copier les KO** pour partage et correction

### Corrigé
- Routes `DELETE /api/users/{id}`, `DELETE /api/teams/{id}` et `DELETE /api/teams/{id}/members/{uid}` : argument `Request` manquant → « Erreur interne »
- Création / ping registres : import manquant `App\Registry\Client` (`RegistryClient not found`)
- Ping nœud / join agent : import manquant `App\Security\AgentTls`
- Proxy Docker create : `NetworkingConfig.EndpointsConfig` — `{}` ne devient plus `[]` (rejet Go/Docker)
- Suite Tests : Aliases réseau + skip cascade si create conteneur échoue

### Amélioré
- Suite Tests : skip automatique des nœuds hors ligne (`Status ≠ 1`)
- **Export stack** : pré-contrôle de taille des volumes/binds (max 1,5 Go) — omis avec message clair au lieu de faire échouer tout le ZIP ; encodage UTF-8 correct des avertissements
- **Pagination** : sélecteur « Par page » (10 / 20 / 50 / 100 / 200) sous les listes paginées — préférence mémorisée (`dm_page_size`)
- **MàJ images** : pastilles conteneurs / stacks mises à jour au fur et à mesure (contrôles unitaires en parallèle, page visible en priorité) au lieu d’attendre tout le lot

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.8`**

## [2.3.7] — 2026-11-13

### Ajouté
- **Navigation temporelle** sur les courbes **Ressources hôte** (dashboard) et le modal **Ressources** conteneur — Préc. / Maintenant / Suiv. + chips de fenêtre, sur toute la rétention
- Actions conteneur / stack : boutons start / stop / restart (et console / stats) **grisés** selon l’état

### Amélioré
- Liste **Conteneurs** : colonne **État** avant **Image**
- Site vitrine `/` : **thème clair**
- Documentation console / API métriques (`until`) mise à jour
- Menu Paramètres : retrait de l’entrée **Tests API**

### Corrigé
- Pastilles **CVE** : plus de disparition au rechargement (ensure ne réécrit que les cellules en attente ; conservation du dernier scan si Trivy KO)

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.7`**

## [2.3.6] — 2026-11-13

### Ajouté
- **Topologie** (détail conteneur / stack) : schéma réseau (hub = réseau, cartes = conteneurs) avec **volumes / binds montés** sur chaque carte (`source → chemin · rw|ro`)
- Clic sur un volume nommé depuis la carte → page Volumes

### Amélioré
- **Topologie mode clair** : contraste du hub, des IP et des pastilles de montage (chemins lisibles)

### Corrigé
- **Volumes** : la découverte automatique (binds / volumes des conteneurs hors app) est réservée aux **administrateurs**

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.6`**

## [2.3.5] — 2026-11-13

### Amélioré
- **Versions images** : sous-versions lues depuis `Config.Env` (`PG_VERSION`, etc.) — ex. `pg16` affiche `16.15-…` → `16.16-…` au lieu du seul tag flottant
- Invalidation du cache digest/status quand la version distante n’était que le tag flottant
- **Volumes** : les binds (et volumes Docker) montés par des conteneurs démarrés hors WharfMaster (Compose externe) apparaissent dans Volumes — sync depuis les `Mounts` + pastille `bind · conteneur`

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.5`**

## [2.3.4] — 2026-11-13

### Corrigé
- **MàJ image conteneur** : recreate Docker échouait (`ExposedPorts` envoyé en tableau `[]` au lieu d’un objet) — pastille orange / upgrade depuis la liste Conteneurs

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.4`**

## [2.3.3] — 2026-11-13

### Ajouté
- **Cache MàJ conteneurs** : résultat « à jour / mise à jour » mémorisé 24 h par nœud (comme les stacks)
- Pastilles MàJ : réaffichage immédiat depuis le cache session au rechargement

### Amélioré
- Suppression multiple d’images : continue après un échec (2ᵉ passe pour dépendances) ; messages avec **noms/tags**, pas les SHA
- Cache digests : les échecs registre ne restent plus bloqués 24 h (TTL court 10 min)
- Compose : `pull_policy: build`, scheduler sans bind-mount fichier hôte
- Captures vitrine (`site/shots`) incluses dans l’image Docker

### Corrigé
- Init admin / changement MDP : import manquant `PasswordPolicy` (« Erreur interne »)
- Onglet Diagnostics retiré du sous-menu Paramètres

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.3`**

## [2.3.2] — 2026-11-12

### Ajouté
- **Thème Beacon** : 4ᵉ thème (charbon / ambre signal) dans le cycle header
- **Export stack** : ZIP compose + `.env` + données volumes/binds depuis le détail stack
- Navigation temporelle des courbes dashboard (Préc. / Suiv. / fenêtres) sur toute la rétention

### Amélioré
- Hero dashboard : artwork confiné à droite, texte toujours lisible
- Noms de volumes alignés sur le style stacks/conteneurs (`name-cell` gras)
- Ordre détail stack : Images → Compose → Planifications → Export

### Corrigé
- Upload drag-and-drop volumes : import manquant `VolumeBrowser` (« Erreur interne »)
- Téléchargement export stack plus fiable (statut sous le bouton, auth GET)

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.2`**

## [2.3.1] — 2026-11-11

### Ajouté
- **Harbor Glass** : thème glass/teal (aurora), défaut à la première visite ; bascule header ☀ / ✦ / ☾ (Sombre → Harbor Glass → Clair)
- Hero dashboard (visuel harbor) ; sparklines cliquables → modal métriques
- Console interactive **WebSocket** (`console-ws` Go) : TTY conteneur via Apache proxy + agent
- Badges de statut plus lisibles ; icônes mockup dashboard

### Amélioré
- Stacks / conteneurs : actions liste (redeploy, détail), puce image, focus conservé après action ; Annuler éditeur → `#stacks`
- URLs : distinction **PublicURL** (WharfMaster) vs **PortsHostURL** (liens ports)
- Boutons d’action Harbor Glass plus contrastés ; pastilles CPU/RAM gardent le code couleur vert / ambre / rouge
- Thème retiré des Paramètres (préférence navigateur uniquement)

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.1`**

## [2.3.0] — 2026-11-09

### Ajouté
- **Profil** (avatar) : compte, changement de mot de passe, gestion des **clés API** personnelles
- API tokens self-service : `GET/POST /api/users/{id}/tokens`, `DELETE /api/users/{id}/tokens/{tid}` — la clé hérite des droits du propriétaire (rôle, ACL, partages)
- **MàJ image en un clic** : pastille stack cliquable (pull + redeploy) ; action équivalente côté conteneur
- Détail stack : liste des **conteneurs liés** avec actions rapides
- Toolbars d’actions **à plat** (stacks / conteneurs) ; dates de création visibles

### Amélioré
- Courbes / sparklines : échelle depuis 0 (plus de courbes « plates » invisibles)
- Polling métriques (page visible, seuils de charge)
- Documentation console (`docs/DOCUMENTATION.md`) alignée 2.3

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.3.0`**
- Auth API : JWT **ou** `X-API-Key` (Profil)

## [2.2.2] — 2026-11-09

### Ajouté
- Pastille **CPU / RAM** live dans la liste des conteneurs (barres + %) ; clic → modal ressources
- Rafraîchissement périodique des charges (~4 s) sur la liste / détail conteneur

### Corrigé
- Courbes de métriques conteneur vides : scope `ctr:…` tronqué à 64 caractères à l’écriture, clé complète à la lecture
- Alignement des pastilles « Mise à jour » (libellé toujours présent, halo réservé)
- Traits de tableau en escalier : `display:flex` retiré de `td.name-cell`

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.2.2`**
- Anciennes lignes métriques tronquées toujours lisibles / migrées au premier échantillon

## [2.2.1] — 2026-11-09

### Ajouté
- **Partage de ressources** : partage stack / conteneur / volume / réseau entre utilisateurs (indépendant des ACL nœuds) ; cascade stack → ressources Compose ; `GET/POST/DELETE /api/shares`
- **Tests API Docker** (Diagnostics) : suite création → suppression (image, volume, réseau, conteneur) sur `#settings/diagnostics/api`
- Badge version console lu dynamiquement depuis `/api/status`

### Amélioré
- Menus d’actions conteneurs / stacks (overflow « … »)
- Modal schéma d’usage réseau (IP / ports)
- Ordre de navigation latérale

### Corrigé
- Vérification des mises à jour d’images / stacks (`ImageUpdateChecker` manquant)
- Création de planifications (`use App\Schedule\CronExpr`)
- Suppression de planifications (route `DELETE` sans `Request` → TypeError « Erreur interne »)
- Modal planification (`bag.DOW_LABELS`)

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.2.1`**

## [2.2.0] — 2026-11-09

### Breaking
- **DocumentRoot = `public/` uniquement** — `src/`, `config/`, `var/`, `agent/` hors webroot
- Front controller unique `public/index.php` (`/api`, `/app`, `/agent/*`, `/docs/*`, `/` vitrine)
- Plus de fallback **`/var/run/docker.so`** ni rename auto **`portainer.sqlite`** — lancer `php bin/migrate-legacy.php`
- URLs `/public/…` → `/assets/…` et `/agent/…` ; volume runtime = `var/`

### Ajouté
- **Diagnostics admin** : Paramètres → Diagnostics (`#settings/diagnostics`) + `GET /api/system/diagnostics`
- Structure `docker/`, `bin/`, `SECURITY.md`, `composer.json`, `package.json` (esbuild)
- Site vitrine servi sur `/` depuis `site/`

### Code
- **PHP** : kernel `App` + `Http\Router` + `AppContext` + contrôleurs par domaine
- **JS** : modules ES sous `public/assets/js/src/` ; bundle `npm run build` → `public/assets/js/app.js`

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.2.0`**
- Migration : `php bin/migrate-legacy.php` puis rebuild image

## [2.1.0] — 2026-11-09

### Ajouté
- **Images / CVE** : à l’ouverture de la page Images, scan auto de toutes les images taguées (pastille **CVE OK** / C·H·M) ; plus d’icône de scan manuel ; cache **24 h** aligné sur la vérif. de mises à jour d’images
- **Volumes bind** : volumes host bind gérés côté admin + sync automatique depuis les Compose
- **Conteneurs — métriques** : modal CPU / RAM / réseau ; icônes colorées selon la charge ; fenêtre / rétention partagées avec le dashboard (défaut 72 h / 90 j)
- **Conteneurs — images** : indicateur de statut de mise à jour (comme les stacks) ; plus de Pull+recreate sur un conteneur (upgrade via stack)
- **Agents** : téléchargement d’un **pack ZIP** (Dockerfile, sources, `docker-compose.yml`, `deploy.sh`, `.env` prérempli) en plus de la commande `curl | sh`

### Amélioré
- UX console : menus, logs colorés, modales redimensionnables, liste stacks

### Compatibilité
- Image / tag agent par défaut : **`wharfmaster-agent:2.1.0`**
- Endpoint admin : `POST|GET /api/nodes/agent-bundle`
- Endpoint : `POST /api/endpoints/{id}/images/scans/ensure`

## [2.0.1] — 2026-11-08

### Amélioré
- **Planifications** : formulaire user-friendly (tous les jours / lun–ven / hebdo / horaire) au lieu du cron brut ; résumé en français
- Badge version console aligné sur **2.0.1**

## [2.0.0] — 2026-11-08

Release majeure : gouvernance multi-équipes, SSO AD, ACL par nœud, scheduler, scan CVE Trivy, et UX Paramètres / Nœuds revue.

### Ajouté
- **Équipes** : CRUD + membres (recherche / ajout / retrait), mapping groupe AD
- **ACL par nœud** : rôles `read` / `operate` / `admin` (user ou équipe)
  - gestion depuis **Nœuds → Accès** (recherche user/équipe)
  - filtrage endpoints + enforcement proxy Docker / stacks
  - migration : users existants conservent `operate` partout
- **SSO Active Directory / LDAP** : Paramètres → Authentification
  - host / TLS / LDAPS / bind / filtre / attribut username
  - provision users au login + sync groupes → équipes
- **Scheduler** : cron start / stop / restart de stacks + sidecar Compose
- **Scan CVE Trivy** (0.76.2 dans Dockerfile principal + agent)
  - pastilles Images, scan manuel, agent `/scan/image`
  - avis non bloquant à la création conteneur / stack (`POST …/images/advise`)
  - interrupteur global Paramètres `TrivyEnabled`
- **Nœuds** : modal « Ajouter un nœud », édition (renommer, URL agent, URL publique), badge `Disabled`
- Menus admin regroupés sous **Paramètres** (Général, Authentification, Registres, Nœuds, Utilisateurs, Équipes)

### Compatibilité API Portainer CE
- `UserAccessPolicies` / `TeamAccessPolicies` depuis `endpoint_acls` (`RoleId` 1/2/3)
- `PUT /api/endpoints/{id}` accepte policies + renommage
- `GET /api/teams` → tableau nu `[{Id,Name}]` ; détail `?detail=1`
- Alias `GET|POST /api/team_memberships`, `GET /api/teams/{id}/memberships`
- Settings : `LDAPSettings` (+ `Ldap` UI), `TrivyEnabled` / `TrivyInstalled` / `TrivyAvailable`
- Registries : `Type` numérique CE (6=hub, 3=custom) + `RegistryKind` WM
- Endpoint désactivé → `Status` `2` ; flag `Disabled`
- `PUT /api/nodes/{id}` : mise à jour métadonnées nœud
- `GET /api/users/{id}` ; `AuthSource` correct sur `/api/users/me`

### Breaking / migration
- Image / tag agent par défaut : **`wharfmaster-agent:2.0.0`** (rebuild / `install.sh` mis à jour)
- Compose : service **`scheduler`** optionnel mais présent dans `docker-compose.yml`
- Les droits nœud ne se gèrent plus depuis la page Équipes (uniquement via Nœuds → Accès)

## [1.5.0] — 2026-11-08

### Ajouté
- **Stacks — indicateur d’images** : pastille **verte** (à jour) / **orange** (nouvelle image sur le registre)
  - comparaison digest local vs registre (tags flottants type `latest`)
  - colonne Images dans la liste + détail par service
  - **cache 24 h** + bouton « Rafraîchir images »
- **Stacks — forcer le pull** à la création / mise à jour (`docker compose up --pull always`)
  - case à cocher dans l’éditeur + bouton pull sur le détail
- **Tri des tableaux** (conteneurs, stacks, images, réseaux, volumes) : clic sur les en-têtes, défaut A→Z sur le nom
- Boutons start/stop **contextuels** (vert si arrêté, rouge si démarré) sur conteneurs et stacks
- Lignes des **stacks arrêtées** teintées comme les conteneurs

### Corrigé
- Injection des labels Compose : plus de clés YAML en double (`mapping key already defined`)

## [1.4.8] — 2026-11-08

### Corrigé
- Registres **Harness / Gitness** (`harness.vincz.fr`, etc.) :
  - login **e-mail + jeton** (Basic) pris en charge
  - realm Bearer interne (IP privée) réécrit vers l’URL publique
  - catalogue via l’API Gitness (pas de `/v2/_catalog` côté Harness)
  - jeton sans `scope` en query (sinon 404 Gitness)

## [1.4.7] — 2026-11-08

### Corrigé
- Ports à la création de conteneur :
  - `80` / `80,443` → **interne uniquement** (plus de publication aléatoire type `32804:80`)
  - `0:80` → publication sur **port hôte dynamique** (volontaire)
  - `8080:80` → port hôte fixe

## [1.4.6] — 2026-11-08

### Ajouté
- **Modification des registres** après création (nom, URL, type, identifiants) ; mot de passe vide = inchangé

### Corrigé
- Création de conteneur avec **port interne seul** (`80` / `80/tcp`) : plus d’erreur Docker `PortBindings` / JSON invalide
- Normalisation PHP des bindings vides (`{}` → `[]`) avant envoi à l’API Docker

## [1.4.5] — 2026-11-08

### Ajouté
- **Installation Docker Compose** : `Dockerfile`, `docker-compose.yml`, `.env.example`, entrypoint socket/`var/`
- **Backup complet** (admin, Paramètres) : ZIP SQLite + Compose + Dockerfiles + JWT (`GET /api/backup`)
- Point d’entrée physique **`/app`** (`app/index.php`) pour éviter le 404 Apache si rewrite/AllowOverride manque
- Exemple vhost [`deploy/apache-vhost.conf`](deploy/apache-vhost.conf)

### Modifié
- README : install Docker en option recommandée, dépannage 404 / Docker offline

## [1.4.4] — 2026-11-08

### Ajouté
- **Console conteneur** : exec en TTY avec `TERM` / `COLUMNS` / couleurs (ex. `ls` en colonnes colorées)
- **Éditeur Compose** colorisé (CodeMirror YAML) + lint temps réel (indentation, tabs, parse js-yaml) ; déploiement bloqué si invalide
- Colonne **Usage** sur images, volumes et réseaux (Inutilisé / N conteneurs) + modal listant les conteneurs liés
- **Pagination** (20 / page) sur conteneurs, images, volumes, réseaux et stacks
- Lignes des conteneurs **arrêtés** teintées en rouge léger

### Modifié
- Thème xterm / police console ; aperçu YAML colorisé sur le détail d’une stack

## [1.4.3] — 2026-11-08

### Ajouté
- Historique dashboard en **SQLite** (`metric_samples`) : conteneurs, images, volumes, réseaux, CPU, mémoire, disque
- Courbes KPI et « Ressources hôte » basées sur l’historique réel (plus de sparklines factices)
- Fenêtre des courbes + rétention **configurables** dans Paramètres (défaut 24 h / 90 j)
- Échelle Y **0 % / 50 % / 100 %** sur le graphique ressources hôte
- Modale de **progression** drag-and-drop (déjà en 1.4.2) + upload volume jusqu’à **300 Mo** (endpoint binaire `/upload`, archive Docker)
- Correctif drag-and-drop **multi-fichiers** (snapshot sync du `DataTransfer`)

### Modifié
- Limites PHP/Apache pour gros uploads (`deploy/php-uploads.ini`, `deploy/apache-uploads.conf`)
- Image agent : limites PHP upload relevées (Dockerfile)

## [1.4.2] — 2026-11-07

### Ajouté
- Modale de **progression** lors du drag-and-drop vers un volume (barre %, fichier en cours)

### Modifié
- Upload volume : tous types de fichiers (binaires via `ArrayBuffer` → base64)

## [1.4.1] — 2026-11-07

### Ajouté
- **Drag-and-drop** dans l’explorateur de volumes (fichiers et dossiers, max 2 Mo / fichier)

### Corrigé
- Explorateur / écriture de volumes sur **nœuds agent** (APIs scopées `/api/endpoints/{id}/volumes/…`)
- Ascenseur inutile masqué dans la barre latérale

## [1.4.0] — 2026-11-07

### Ajouté
- **Pinning TLS agent** : empreinte SHA-256 stockée à la jointure / premier ping (TOFU) ; refus si mismatch
- **Chiffrement at-rest** des mots de passe registres (AES-256-GCM, clé `WM_MASTER_KEY` ou `jwt.secret`)
- **`GET /api/health`** : docker, compose, droits `var/`, SQLite
- **`GET /api/backup`** (admin) : export SQLite cohérent
- Image agent **versionnée** (`…/wharfmaster-agent:1.4.0`) injectée dans la commande d’install
- Script [`(supprimé — une seule copie agent/)`]((supprimé — une seule copie agent/)) ; HSTS si HTTPS

### Modifié
- Colonne Nœuds TLS : badge compact + courte empreinte (`pin abcdef…`)
- Version site / console alignées sur 1.4.0

## [1.3.0] — 2026-11-07

### Ajouté
- **Stacks Compose sur nœuds agent** : le principal valide + miroir YAML ; `up` / `down` délégués à l’agent (`/compose/up|down`)
- Image agent : `docker-cli` + plugin Compose ; bind-mount hôte `/var/lib/wharfmaster/stacks` → `/data/stacks`
- Client `AgentComposeClient` ; liste stacks agrégée en mode **Tous les nœuds** (colonne Nœud)

### Modifié
- `install.sh` : `--stacks-dir`, volume stacks, health `compose: true`
- Création / maj / suppression de stacks autorisées sur un endpoint agent sélectionné

### Limites
- Mode « Tous » : create stack exige un nœud précis (pas de placement multi-nœud d’une même stack)
- Pas de sync bidirectionnelle si les fichiers sont édités à la main sur le nœud

## [1.2.0] — 2026-11-07

### Ajouté
- **Vue « Tous les nœuds »** dans le sélecteur : dashboard et listes (conteneurs, images, volumes, réseaux) **agrégés** avec colonne Nœud
- Répartition par nœud sur le dashboard commun ; échantillon équitable (plus seulement le nœud local)
- Enrôlement guidé : saisie IP + nom → commande `install.sh` **prête à coller** (URL publique configurable)
- Re-join idempotent (même advertise = renouvellement du secret agent, plus d’erreur 409)
- Colonne **TLS** (expiration / date de renouvellement) ; agent HTTPS autosigné avec renouvellement auto ~30 j avant expiry

### Modifié
- Sources agent servies en statique (`public/agent/.htaccess`) pour le build local si le pull d’image échoue
- Commande d’install basée sur l’**URL publique / hôte** (paramètres) ou l’origine de la requête

### Corrigé
- Création de conteneur : `PortBindings` / `ExposedPorts` vides plus envoyés comme `[]` (rejet Docker)
- Statut « En ligne » en mode Tous les nœuds (poll qui n’appelait plus `Api.docker()` à tort)
- Ascenseur horizontal inutile dans le panneau Nœuds du dashboard

## [1.0.2] — 2026-11-07

### Ajouté
- Journaux d’audit applicatif
- Logs conteneur enrichis (suivi live, recherche, export)

## [1.0.1] — 2026-11-06

Première version stable (alors nommée Docker Manager, devenu **WharfMaster**).
