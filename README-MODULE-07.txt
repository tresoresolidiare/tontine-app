MODULE 07 — EXPORTS PDF/TEXTE ET PIÈCES JUSTIFICATIVES
=====================================================

PRÉREQUIS
---------
- Projet déjà mis à jour jusqu'au Module 04 (migrations SQL 001 à 006 déjà exécutées).
- Base Neon : neondb ; schéma : tontine.
- Conserver le DATABASE_URL / APP_ORIGIN et les cookies de session existants.
- Aucun changement de package.json, package-lock.json, .env ou node_modules.
- Compatible avec l'architecture Next.js 15 / Node.js et Termux : aucun paquet supplémentaire.

CONTENU
-------
- Export de reçus et récapitulatifs en PDF et en texte depuis l'espace membre.
- WhatsApp conserve le partage texte ; le PDF peut être téléchargé ou transmis par la feuille de partage Android si le navigateur le permet.
- L'administrateur peut exporter le registre récent en PDF ou en texte.
- Import facultatif d'une image lors de l'enregistrement d'une cotisation (preuve de réception).
- Import facultatif d'une image lors de la validation d'un ramassage par roulette ou manuel (preuve d'envoi).
- Ajout possible d'une preuve après l'enregistrement depuis les historiques administrateur.
- Images acceptées : JPEG, PNG, WebP ; maximum 5 Mo par fichier.
- Vérification du type par signature binaire, empreinte SHA-256 et contrôle d'intégrité à la lecture.
- Images stockées dans PostgreSQL BYTEA, jamais dans /public ; route de lecture authentifiée.
- Un membre ne peut lire que les preuves liées à ses propres opérations ; l'administrateur peut lire toutes les preuves.
- Les preuves sont append-only : UPDATE, DELETE et TRUNCATE sont refusés par PostgreSQL.
- Une insertion de preuve déclenche aussi la notification SSE de la migration 006.

INSTALLATION DANS TERMUX
------------------------
1. Télécharger tontine-module-07-patch.zip dans le stockage du téléphone.
2. Ouvrir Termux et exécuter :

   cd ~/tontine-module-2-starter
   cp -a . ../tontine-backup-module07
   unzip -o ~/storage/downloads/tontine-module-07-patch.zip -d .

   Si le fichier ZIP est dans un autre dossier, adapter uniquement son chemin.

3. Ne pas supprimer ni réinstaller node_modules. Ne pas modifier .env.

MIGRATION NEON 007
------------------
1. Ouvrir le projet Neon, base neondb, puis SQL Editor.
2. Ouvrir le fichier sql/007_evidence_attachments.sql extrait du ZIP.
3. Exécuter son contenu UNE SEULE FOIS.
4. La migration suppose que les migrations 004, 005 et 006 sont déjà présentes.
   Ne pas relancer les migrations 001 à 006.

DÉMARRAGE
---------
Dans Termux :

   cd ~/tontine-module-2-starter
   npm run typecheck
   npm run dev

Puis ouvrir http://localhost:3000.

TESTS DE VALIDATION
-------------------
A. Cotisation / preuve de réception
- Dans Gestion, enregistrer une cotisation avec une image JPEG ou PNG facultative.
- Vérifier que l'opération apparaît dans le registre et que sa vignette ouvre l'image.
- Se connecter comme membre concerné : la preuve doit apparaître dans Mes cotisations.
- Se connecter comme un autre membre : l'URL de cette preuve doit répondre 404.

B. Ramassage / preuve d'envoi
- Valider un ramassage de roulette avec une image facultative.
- Créer aussi, si nécessaire, une attribution manuelle avec une image facultative.
- Vérifier les images dans les historiques admin et chez le bénéficiaire concerné.

C. Validation des fichiers
- Une image > 5 Mo doit être refusée.
- Un fichier renommé .jpg mais dont la signature n'est pas JPEG doit être refusé.
- Un fichier SVG, PDF, GIF ou autre format doit être refusé.
- Un administrateur peut ouvrir une preuve ; un membre non concerné ne le peut pas.
- Après import, l'empreinte SHA-256 doit être vérifiée à la lecture.

D. Append-only
- Essayer UPDATE puis DELETE sur tontine.proof_attachments : PostgreSQL doit refuser avec APPEND_ONLY.
- Essayer TRUNCATE : PostgreSQL doit également refuser.
- Vérifier qu'une preuve existante reste visible après une nouvelle preuve ajoutée.

E. PDF / texte / WhatsApp
- Depuis Suivi, exporter un reçu cotisation en PDF puis en texte.
- Exporter le reçu de ramassage et le récapitulatif du groupe.
- Tester le partage texte WhatsApp.
- Sur Android, tester « Partager PDF » ; si le navigateur ne supporte pas le partage de fichiers, le PDF est téléchargé.
- Ouvrir un PDF avec un lecteur PDF et vérifier le nombre de pages et le contenu.

F. Non-régression
- Vérifier connexion, inscription OTP, cookie HttpOnly, session scrypt, /gestion, /suivi.
- Vérifier cotisations, parts, ramassages, roulette, SSE et présence.
- Vérifier que l'ajout d'une preuve diffuse une notification SSE.

LIMITES / CHOIX TECHNIQUES
--------------------------
- Les fichiers sont stockés dans la base Neon : aucune dépendance de stockage payante séparée n'est nécessaire, mais les octets consomment le quota de stockage de la base.
- La limite est de 5 Mo par image. Prévoir une politique d'archivage hors application si le volume devient important ; l'application ne supprime pas les preuves.
- Le PDF utilise une police PDF standard et normalise les caractères accentués en ASCII pour rester sans dépendance externe.
- WhatsApp via wa.me accepte le texte prérempli, pas l'ajout automatique d'un fichier. Le bouton « Partager PDF » ouvre la feuille de partage native lorsque disponible ; choisir WhatsApp dans cette feuille.
- Le ZIP ne contient aucun fichier de configuration secret, aucun node_modules et aucun manifeste npm.
