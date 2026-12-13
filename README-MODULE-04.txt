APPLICATION DE TONTINE — LIVRAISON 04
Temps réel SSE, animation synchronisée, parts historisées, échéances détaillées, reçus WhatsApp et exports CSV.

PRÉSERVATION
- Ne remplacez pas .env, node_modules, package.json ou package-lock.json.
- Le ZIP ne contient que les fichiers applicatifs modifiés/ajoutés et la migration 006.
- L'authentification existante, les cookies HttpOnly, scrypt, les contrôles Origin/admin, les correctifs 42P08/TS2345 et les migrations 001 à 005 sont conservés.
- Ne rejouez aucune migration 001 à 005.

INSTALLATION TERMUX
1. Faire une copie de sauvegarde du dossier projet.
2. Extraire le ZIP à la racine de ~/tontine-module-2-starter en conservant les chemins.
3. Dans Neon, base neondb, schéma tontine, exécuter UNE FOIS sql/006_realtime_notifications.sql.
4. Dans Termux :
   npm run typecheck
   npm run dev
5. Tester /, /gestion et /suivi avec les rôles admin et membre.

NOUVEAUTÉS
1. SSE PostgreSQL
- Nouvelle route GET /api/realtime/events, authentifiée et réservée aux sessions actives.
- Le serveur écoute PostgreSQL LISTEN/NOTIFY sur une connexion directe dédiée partagée par processus, et diffuse les événements aux navigateurs. Si DATABASE_URL est un hostname Neon avec le suffixe -pooler, le serveur dérive le hostname direct sans modifier .env ; les requêtes métier continuent d'utiliser le pool configuré.
- Les changements des registres, tarifs, cycles, membres, présence et identité déclenchent une notification après commit.
- Les pages /gestion et /suivi rechargent les données après notification, avec un contrôle de secours toutes les 30 secondes.
- La présence reste basée sur heartbeat toutes les 20 secondes et fenêtre de validité de 60 secondes.
- Si SSE ne peut pas se connecter, les pages gardent leur actualisation de secours.

2. Roulette
- /gestion et /suivi calculent la progression à partir de animation_started_at, animation_duration_ms et serverNow fournis par PostgreSQL.
- Le serveur reste seul responsable du choix du gagnant et de l'heure de départ. Le navigateur n'effectue aucun tirage.
- Les clients arrivant après la fin de l'animation affichent directement le bénéficiaire final.

3. Parts et transparence financière
- Nouvelle table append-only tontine.membership_share_history.
- Une modification des parts crée une ligne datée, justifiée et auditée ; aucune ligne historique n'est modifiée/supprimée.
- Valeur par défaut : 1 part tant qu'aucune ligne d'historique n'existe.
- Les échéances DAY/WEEK/MONTH sont calculées par période à partir de la date d'effet du tarif. Le nombre de parts applicable est celui dont la date d'effet est active à la date d'échéance.
- Les cotisations nettes incluent les régularisations signées.
- /suivi affiche attendu, payé, reste, avance, nombre de périodes impayées, nombre de parts et prochaine échéance.
- Les parts sont limitées à 1–100. Une seule modification par membre et par date d'effet.

4. Reçus et exports
- Reçus individuels de cotisation et de ramassage partageables via WhatsApp.
- Récapitulatif des 10 derniers ramassages partageable sur WhatsApp.
- Export CSV des cotisations personnelles et du registre des ramassages, compatible tableur (UTF-8 BOM, séparateur point-virgule, protection contre les formules CSV).
- Aucun envoi WhatsApp automatique ; l'utilisateur confirme le partage dans WhatsApp.

5. Identité
- La route publique /api/site/branding expose uniquement le nom du site, le nom du groupe, le nom d'affichage de l'agent et le logo.
- L'accueil, /gestion et /suivi reprennent ces réglages. Le groupe reste en XOF ; cette livraison ne modifie pas sa devise.

MIGRATION 006
- Crée membership_share_history et ses contraintes/index.
- Protège cette table contre UPDATE, DELETE et TRUNCATE avec la fonction APPEND_ONLY de la migration 004.
- Installe des triggers PostgreSQL NOTIFY sur les tables métier pertinentes.
- Migration transactionnelle et rejouable : les triggers de notification sont remplacés proprement et la table est créée avec IF NOT EXISTS.

TESTS CRITIQUES
A. Déploiement / sécurité
- Vérifier npm run typecheck à 0 erreur, puis démarrer le serveur.
- GET /api/realtime/events sans session : 401 ; membre suspendu/archivé : 403.
- Deux navigateurs connectés reçoivent la même notification après une cotisation ou un ramassage validé.
- Déconnecter le réseau : le flux SSE se reconnecte et le contrôle de secours actualise les pages.

B. Présence
- Ouvrir / avec un compte membre : heartbeat toutes les 20 secondes.
- Vérifier le voyant en ligne dans /gestion.
- Fermer le navigateur : disparition au plus tard après 60 secondes, sous réserve du contrôle de secours.

C. Roulette
- Lancer un tirage avec deux membres connectés.
- Vérifier que les deux clients reçoivent le même gagnant, animation_started_at et animation_duration_ms.
- Recharger un navigateur au milieu de l'animation : il rejoint la progression correcte au lieu de redémarrer à zéro.
- Recharger après la fin : le bénéficiaire final reste affiché.

D. Parts / calculs
- Sans historique de parts, vérifier 1 part par défaut.
- Enregistrer 2 parts à une date d'effet ; vérifier que les échéances postérieures utilisent 2 parts et les précédentes conservent l'ancienne valeur.
- Enregistrer une régularisation positive puis négative sur une cotisation ; vérifier le net attendu/payé.
- Essayer 0, 101 parts et une deuxième ligne à la même date : refus.
- UPDATE/DELETE/TRUNCATE de membership_share_history : erreur APPEND_ONLY.

E. Reçus / identité
- Partager un reçu de cotisation, un reçu de ramassage et le récapitulatif groupe.
- Exporter les deux CSV et les ouvrir dans un tableur.
- Modifier le nom, l'agent et le logo : vérifier accueil, /gestion et /suivi.

LIMITES CONNUES
- SSE utilise PostgreSQL LISTEN/NOTIFY avec une connexion dédiée partagée au niveau du processus Node. En cas de redémarrage ou de coupure, EventSource se reconnecte et l'actualisation de secours demeure active.
- Un export PDF n'est pas inclus dans cette livraison ; les exports sont CSV et les reçus sont partageables par WhatsApp.
- Le système de parts est historisé et pris en compte dans les échéances des cotisations. Il ne modifie pas rétroactivement les paiements ni les tirages.
- Les échéances mensuelles suivent l'anniversaire de la date d'effet, avec ajustement au dernier jour du mois lorsque le jour n'existe pas.

VALIDATION
Le code source de cette livraison doit encore être vérifié avec le typecheck réel du projet dans votre Termux. La migration 006 doit être exécutée sur votre base Neon avant d'ouvrir les pages qui lisent l'historique des parts et le flux SSE. Aucun accès à votre .env ou à votre base Neon n'a été utilisé pour cette génération.
