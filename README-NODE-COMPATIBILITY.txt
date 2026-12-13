CORRECTIF DE COMPATIBILITÉ NODE.JS — TONTINE / MODULE 11

Diagnostic basé sur l'archive fournie :
- aucun import `next/document` ni composant `<Html>` dans le code applicatif ;
- aucun dossier Pages Router ni fichier `_document`, `_error`, 404 ou 500 ;
- `src/app/layout.tsx` est conforme au Root Layout App Router ;
- le projet utilise Next.js 15.5.x.

L'erreur `<Html> should not be imported outside of pages/_document` pendant
le pré-rendu de /404 ou /500 est connue dans Next.js 15.5.x sur des versions
récentes de Node.js (signalements à partir de Node 25). Dans ce cas, l'erreur
est levée par le runtime interne de Next.js, même sans import fautif dans
l'application.

CORRECTIF :
- `.nvmrc` sélectionne Node 22 ;
- `package.json` et `package-lock.json` bornent les versions Node acceptées
  à `>=20.9.0 <25`, afin d'éviter de présenter Node 25/26 comme compatibles.

AUCUN fichier métier, API, composant, règle de sécurité, migration SQL,
`.env` ou `node_modules` n'est inclus dans ce patch.

APPLICATION DANS TERMUX :
1. À la racine du projet, extraire ce patch en conservant les chemins.
2. Installer/utiliser Node 22 (par exemple avec nvm) :
      nvm install 22
      nvm use 22
      node -v
   Vérifier que `node -v` affiche v22.x.
3. Ne pas supprimer `node_modules` et ne pas relancer les migrations.
4. Exécuter :
      rm -rf .next
      npm run typecheck
      npm run build

Si `nvm` n'est pas installé dans Termux, utiliser un gestionnaire Node
compatible Termux pour installer Node 22. Ne pas lancer le build sous Node 26.

IMPORTANT :
Ce patch encadre la version Node compatible ; il ne contient pas de changement
du code applicatif. La compilation de production doit être confirmée dans
l'environnement du projet après bascule vers Node 22. Le contenu de l'archive
fourni ne permet pas d'exécuter le build ici, car node_modules n'y figure pas.
