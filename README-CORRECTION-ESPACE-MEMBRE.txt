CORRECTION — ESPACE MEMBRE ET VISIBILITÉ DES MOTS DE PASSE

Contenu du patch
----------------
- src/app/api/member/overview/route.ts
  * GET utilise la session authentifiée avec getCurrentUser(), puis vérifie le rôle MEMBER et l'appartenance au groupe.
  * Les cotisations, tirages, parts et justificatifs personnels sont filtrés sur l'identifiant de l'appartenance du membre connecté.
  * Les données communes du groupe (membres éligibles, tirages et ramassages validés, présence) restent visibles dans l'espace de suivi.
  * POST reste strictement protégé par requireAdmin() et assertSameOrigin(). Les actions de gestion ne sont pas ouvertes aux membres.
  * Les montants des statuts sont calculés avec BigInt côté serveur. Si plusieurs fréquences de cotisation sont actives simultanément, le statut est affiché « À confirmer » plutôt que d'affecter arbitrairement les paiements à plusieurs fréquences, car le schéma actuel ne stocke pas la fréquence sur chaque paiement.
  * Aucun changement SQL ni modification du registre financier.
- src/app/suivi/page.tsx
  * Déclare et affiche le message d'explication du statut lorsque plusieurs fréquences sont actives.
- src/app/page.tsx
  * Ajoute les boutons SVG œil / œil barré aux champs mot de passe de connexion et d'inscription.
  * Les boutons sont de type button, accessibles au clavier et dotés d'aria-label / aria-pressed.
- src/app/globals.css
  * Styles responsives et focus visibles des boutons de visibilité.

Installation dans Termux
------------------------
Depuis le dossier du projet :

  cd ~/tontine-module-2-starter
  cp -a src/app/api/member/overview/route.ts ../overview-route.before-member-fix.ts
  cp -a src/app/suivi/page.tsx ../suivi-page.before-member-fix.ts
  cp -a src/app/page.tsx ../home-page.before-password-toggle.tsx
  cp -a src/app/globals.css ../globals.before-password-toggle.css
  unzip -o ~/storage/downloads/tontine-espace-membre-password-fix.zip -d .

Puis :

  npm run typecheck
  npm run build

Aucune migration n'est à exécuter. Ne remplacez pas .env, node_modules, package.json ou package-lock.json.

Scénarios de validation
-----------------------
1. Se connecter avec un compte role=MEMBER actif et ouvrir /suivi : la page doit charger, sans « Accès administrateur requis ».
2. Vérifier que les cotisations, tirages, parts et justificatifs retournés correspondent uniquement à ce membre.
3. Vérifier que les tirages et ramassages communs du groupe restent visibles dans les sections de groupe.
4. Se connecter comme administrateur et tenter GET /api/member/overview : l'accès est refusé car cette page est l'espace membre.
5. Tenter POST /api/member/overview avec un compte membre : réponse 403 ; les actions restent administrateur uniquement.
6. Se connecter comme membre et vérifier GET /api/admin/ledger, /api/admin/members et les actions de gestion : elles restent protégées.
7. Sur /?mode=login, afficher puis masquer le mot de passe. Vérifier que le formulaire se soumet toujours.
8. Sur /?mode=register, afficher puis masquer le mot de passe. Vérifier que l'OTP et les validations restent inchangés.

Notes de validation
-------------------
Le patch a passé une analyse syntaxique TypeScript/TSX et des contrôles statiques ciblés sur le cloisonnement des données et la protection POST admin. Le build Next.js complet et les requêtes SQL n'ont pas pu être exécutés dans l'environnement de préparation (node_modules et connexion Neon non fournis). Exécuter typecheck/build puis les scénarios ci-dessus dans le projet local et sur un déploiement de préproduction.
