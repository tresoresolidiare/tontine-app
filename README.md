# Application de tontine — Module 2

Socle Next.js / TypeScript pour l'authentification personnalisée avec Neon PostgreSQL.
Le code OTP est généré côté serveur et transmis manuellement par l'administrateur.
Aucun agrégateur de paiement et aucun flux de mot de passe oublié.

## 1. Pré-requis

- Node.js 20.9+
- npm
- Neon PostgreSQL, base `neondb`, schéma `tontine`
- Les migrations 001, 002, initialisation du groupe, 003 et la migration de sécurité/rate-limit exécutées.

## 2. Installation

```bash
npm install
cp .env.example .env
```

Renseigner `DATABASE_URL` avec l'URL **poolée** Neon (hostname contenant `-pooler`) pour les requêtes web.
Garder l'URL non poolée pour les migrations et opérations administratives.

Générer deux secrets indépendants :

```bash
openssl rand -base64 48
openssl rand -base64 48
```

Placer les résultats dans `RATE_LIMIT_HMAC_KEY` et `SESSION_PEPPER`.
Ne jamais committer `.env`.

## 3. Proxy et adresse IP

`TRUSTED_PROXY_HOPS=0` en développement local.
En production, régler ce nombre selon l'architecture réelle du fournisseur d'hébergement. Le code lit `X-Forwarded-For` uniquement si cette confiance est explicitement activée et sélectionne l'adresse client avant le nombre configuré de proxys de confiance.

Ne jamais accepter aveuglément `X-Forwarded-For` depuis Internet : un client peut fabriquer cet en-tête si le proxy ne le réécrit/filtre pas.
Ne pas mettre `TRUSTED_PROXY_HOPS=1` sans confirmer que le proxy frontal ajoute effectivement un saut fiable.

## 4. Créer le premier administrateur

Cette commande est à exécuter une seule fois depuis un terminal serveur sûr :

```bash
npm run bootstrap:admin
```

Elle demande le secret temporaire, le téléphone international, le nom affiché et un mot de passe.
Elle refuse de créer un deuxième administrateur.
Après création, supprimer `BOOTSTRAP_ADMIN_SECRET` de l'environnement de déploiement.
Le premier administrateur n'est pas un membre de la tontine et n'obtient donc pas d'appartenance membre.

## 5. Démarrer

```bash
npm run dev
```

Routes API :

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `POST /api/admin/otp` (génération et révocation préalable des anciens codes)
- `DELETE /api/admin/otp` (révocation explicite par téléphone, administrateur connecté uniquement)

Toutes les routes mutantes exigent un en-tête `Origin` correspondant à `APP_ORIGIN`.
Les réponses ne renvoient jamais de hash ni de mot de passe.

## 6. Limitation de débit incluse

Les compteurs utilisent des UPSERT atomiques PostgreSQL (concurrence sûre sans incrément côté navigateur).

| Route | Limite IP | Limite téléphone/compte |
|---|---|---|
| Connexion | 10/min, 60/h | 5/min, 25/h par téléphone |
| Inscription | 5/min, 20/h | 2/min, 5/h par téléphone |
| Génération OTP admin | 5/min, 30/h | 3/min, 15/h par admin ; 2/min, 5/h par téléphone cible |

Les limites sont des valeurs de départ à ajuster après observation du trafic réel.
Une limite atteinte répond HTTP 429 avec `Retry-After`.
Les événements de sécurité stockent l'IP observée, le hash HMAC du téléphone, la route, la décision et l'heure.

## 7. Limites des IP, VPN et réseaux partagés

- Une IP publique peut être partagée par une famille, une entreprise ou tout un réseau mobile (CGNAT). Une limite IP trop basse peut donc pénaliser plusieurs vrais membres.
- Un VPN, proxy ou réseau mobile peut faire changer l'IP ; une limitation IP seule ne bloque pas durablement un attaquant.
- Les compteurs téléphone et compte réduisent le contournement par rotation d'IP.
- Les numéros inexistants sont aussi limités, afin d'éviter l'énumération et le bombardement OTP.
- Ne jamais bannir automatiquement un membre uniquement parce que son IP change.
- En production, protéger les routes par un WAF / anti-DDoS du fournisseur d'hébergement ; PostgreSQL rate limiting ne remplace pas la protection volumétrique réseau.

## 8. Points de sécurité à compléter avant production

- Configurer précisément le nombre de proxys de confiance.
- Ajouter une interface admin/membre et un contrôle d'accès à chaque route métier.
- Mettre en place une politique de conservation des IP. Les journaux actuels sont append-only ; une conservation bornée devra être conçue par partitionnement/archivage contrôlé, pas par DELETE applicatif.
- Ajouter un CAPTCHA adaptatif uniquement après plusieurs signaux de risque, sans le rendre obligatoire pour tous.
- Ajouter des alertes sur les pics de refus et les volumes OTP.
- Tester le comportement sur un environnement de préproduction et vérifier la configuration TLS et les cookies sur le domaine réel.

## 9. Tests

```bash
npm run typecheck
npm run build
```

Les tests d'intégration doivent couvrir : OTP incorrect, téléphone différent, OTP expiré, OTP déjà consommé, deux inscriptions simultanées, compte suspendu, session révoquée, accès membre à la route admin, limites minute/heure et IP partagée.


## Termux / Android aarch64 — correctif de compatibilité

Cette version remplace `argon2` par `scrypt` de `node:crypto`, intégré à Node.js. Les mots de passe et OTP utilisent le format `scrypt$v=1$...`. Aucune compilation native npm n'est requise pour le hachage.

Le bootstrap type explicitement le paramètre SQL avec `$2::text` et stocke un HMAC du téléphone dans le journal d'audit.

Commandes Termux après extraction/remplacement des fichiers :

```bash
pkg update
pkg install nodejs-lts
cd ~/tontine-module-2-starter
rm -rf node_modules .next package-lock.json
npm install
npm run typecheck
npm run bootstrap:admin
npm run dev
```

Node 26.3.1 satisfait `engines.node >=20.9.0`. `scrypt` utilise le module crypto intégré à Node et ne nécessite ni argon2, ni compilation native. Python, make et clang ne sont donc pas nécessaires pour le hachage.

Attention : les nouveaux hashes `scrypt` ne sont pas compatibles avec d'anciens hashes Argon2. Cette version convient si aucun compte n'a encore été créé avec l'ancien module. Si des comptes ont déjà un hash Argon2, une migration de vérification à la connexion est nécessaire avant de retirer argon2.

## 10. Interface web — première livraison

L'interface comprend les écrans `/connexion`, `/inscription` et `/admin` (alias vers l'espace sécurisé), le tableau de bord adapté au rôle, la génération/révocation d'invitations OTP, la liste des membres et leurs noms WhatsApp, le thème clair/sombre, une horloge locale et une liste de tâches conservée dans le navigateur.

Endpoints complémentaires :

- `GET /api/auth/me` : identité de la session courante (aucun secret renvoyé).
- `GET /api/admin/members` : liste des membres, administrateur uniquement.

Le To-Do est un outil personnel local au navigateur : il n'est pas partagé entre membres et n'est pas une donnée comptable. La liste des membres est lue depuis PostgreSQL ; les actions OTP continuent d'être validées et enregistrées côté serveur. Les routes admin ne sont pas protégées uniquement par l'interface : chaque endpoint admin appelle `requireAdmin()`.

Aucune dépendance native supplémentaire n'est ajoutée. Le hachage reste `scrypt` via `node:crypto`.
