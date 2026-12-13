MODULE MÉTIER — GESTION DE TONTINE

Cette livraison ajoute une première tranche métier sur le schéma existant tontine.
Elle ne modifie ni .env, ni node_modules, ni package.json/package-lock.json, ni les routes auth.

FICHIERS AJOUTÉS
- src/app/api/admin/ledger/route.ts : lecture du registre et actions serveur (cycle, tarif, cotisation, tirage, ramassage, régularisation).
- src/app/api/admin/members/[id]/route.ts : suspension et archivage.
- src/app/api/member/overview/route.ts : lecture du suivi personnel.
- src/app/gestion/page.tsx : interface de gestion.
- sql/004_immutable_ledger.sql : triggers append-only et index idempotents.

INSTALLATION TERMUX
1. Faire une sauvegarde du dossier du projet.
2. Extraire le ZIP dans ~/tontine-module-2-starter en conservant l'arborescence.
3. Dans Neon SQL Editor, sélectionner neondb puis exécuter sql/004_immutable_ledger.sql.
4. Dans Termux :
   cd ~/tontine-module-2-starter
   npm run typecheck
   npm run dev
5. Se connecter comme administrateur puis ouvrir /gestion ou cliquer « Ouvrir la gestion complète ».

SÉCURITÉ / INTÉGRITÉ
- Le tirage utilise node:crypto randomInt côté serveur, sous transaction et verrouillage du cycle.
- L'unicité (cycle_id, member_id) et (cycle_id, draw_number) demeure garantie par les contraintes existantes.
- Les méthodes de paiement et types de régularisation sont lus depuis pg_enum ; aucune valeur enum n'est devinée.
- Cotisations, tirages, collectes, régularisations et audit_logs deviennent non modifiables/non supprimables après migration.
- Une correction doit être un nouvel ajustement justifié.
- Les suspensions/archivages modifient uniquement le statut du compte et les dates de membership ; aucune ligne financière n'est altérée.
- La page rafraîchit les données toutes les 10 secondes. Ce mécanisme est du polling HTTP, pas encore un transport WebSocket/SSE.

LIMITES À CONNAÎTRE
- La vue membre API est fournie, mais le tableau de bord membre visuel dédié n'est pas encore branché dans l'accueil.
- Les statuts de présence en ligne et l'animation de roulette synchronisée SSE/WebSocket restent à compléter.
- Le calcul des retards/avances et les reçus WhatsApp ne sont pas encore inclus dans cette tranche.
- Le cycle se ferme automatiquement lorsque tous les membres actifs au moment du tirage ont été tirés. En cas de suspension pendant un cycle, les membres suspendus sont retirés de l'ensemble éligible.
- Le montant de ramassage est saisi lors de la validation ; aucun paiement ne transite par la plateforme.

TESTS À EFFECTUER
- npm run typecheck et npm run build.
- Migration SQL exécutée deux fois sans erreur.
- Ouvrir un cycle puis effectuer deux demandes de tirage concurrentes : un seul tirage par requête/numéro/membre.
- Répéter le tirage jusqu'à épuisement des membres actifs : cycle COMPLETED.
- Suspendre un membre avant son tour : il ne doit plus apparaître dans les candidats.
- Essayer UPDATE/DELETE sur contributions, draws, collections, adjustments et audit_logs : PostgreSQL doit refuser avec APPEND_ONLY.
- Enregistrer une cotisation, un ramassage et une régularisation ; vérifier les trois écritures dans le registre.
- Vérifier les méthodes de paiement disponibles depuis l'enum réel Neon.
