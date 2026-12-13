APPLICATION DE TONTINE — LIVRAISON 03
Attribution manuelle des ramassages, registre membre, roulette synchronisée, échéances indicatives et partage WhatsApp.

PRÉSERVATION
- Ne remplacez pas .env, node_modules, package.json ou package-lock.json.
- Les fichiers livrés remplacent uniquement les chemins listés dans le ZIP.
- Authentification, cookies HttpOnly, scrypt, protections Origin/admin et correctifs précédents sont conservés.
- Les migrations 001 à 004 ne sont ni modifiées ni à rejouer.

INSTALLATION TERMUX
1. Faire une copie de sauvegarde du projet.
2. Décompresser le ZIP à la racine du projet, en conservant l'arborescence.
3. Dans Neon, base neondb, exécuter UNE FOIS le fichier sql/005_manual_collections.sql.
4. Dans Termux :
   npm run typecheck
   npm run dev
5. Tester l'espace admin /gestion et l'espace membre /suivi avec deux sessions distinctes.

NOUVEAUTÉS
- L'admin peut enregistrer un bénéficiaire manuel dans un cycle ouvert, sans lancer la roulette.
- Le membre choisi doit être actif, non suspendu, non archivé, et ne doit pas avoir déjà été tiré ou bénéficiaire manuel dans ce cycle.
- Les attributions manuelles et leurs régularisations ont des tables append-only dédiées ; aucune écriture source n'est modifiée/supprimée.
- Le tirage aléatoire serveur exclut les bénéficiaires manuels du même cycle. Les deux opérations verrouillent la ligne du groupe dans une transaction.
- /suivi présente à tous les membres le registre des ramassages confirmés, avec bénéficiaire, cycle, montant, date, moyen et remarque.
- Chaque ramassage partagé dispose d'un lien WhatsApp prérempli ; l'espace membre propose aussi un récapitulatif des 10 derniers ramassages.
- L'administrateur peut personnaliser le nom du site, le nom affiché de l'agent et l'URL du logo (HTTPS ou chemin local).
- Une table de présence éphémère reçoit un heartbeat toutes les 20 secondes depuis le tableau de bord et /suivi ; la liste est considérée en ligne pendant 60 secondes.
- Les tirages portent une heure de départ serveur commune et une durée d'animation ; /suivi calcule l'angle depuis l'horloge Neon pour synchroniser l'animation des membres qui reçoivent l'événement à temps.
- Les statuts de cotisation sont calculés par fréquence active (jour/semaine/mois), à partir de la date d'effet du tarif et du total enregistré depuis cette date.

IMPORTANT — INTERPRÉTATION DES ÉCHÉANCES
Le schéma actuel ne définit pas de fréquence personnelle par membre ni de prorata des parts. Les statuts affichés sont donc des indicateurs par fréquence tarifaire active, calculés sur les versements depuis la date d'effet. Ils ne remplacent pas encore un échéancier individuel contractuel. Si plusieurs fréquences sont actives simultanément, l'écran affiche chacune séparément au lieu d'en choisir arbitrairement une.

MIGRATION 005
- Ajoute manual_collections et manual_collection_adjustments.
- Ajoute les métadonnées animation_started_at / animation_duration_ms aux tirages existants sans modifier leurs écritures métier.
- Protège les nouvelles tables contre UPDATE, DELETE et TRUNCATE via la fonction append-only de la migration 004.
- Ajoute une contrainte d'unicité (cycle_id, member_id) et un contrôle de cohérence groupe/cycle/appartenance.

TESTS CRITIQUES
A. Admin / manuel
- Attribuer un membre actif dans un cycle ouvert : HTTP 200, une ligne manual_collections et une ligne audit_logs.
- Réattribuer le même membre dans le même cycle : refus HTTP 409, aucune seconde ligne.
- Choisir un membre suspendu, archivé ou inactif : refus HTTP 409.
- Choisir un membre déjà tiré dans le cycle : refus HTTP 409.
- Choisir un membre d'un autre groupe ou un cycle fermé : refus.
- Double clic sur l'enregistrement : une seule attribution, le second appel est refusé.
B. Roulette
- Un bénéficiaire manuel ne figure plus parmi les candidats du tirage.
- Un tirage existant exclut le membre du formulaire manuel.
- Deux demandes concurrentes manuel/roulette sont sérialisées par le verrou du groupe.
- Aucun candidat restant : HTTP 409 NO_ELIGIBLE_MEMBER.
- Deux membres connectés voient le même gagnant et la même heure serveur de départ ; l'animation reste calculée depuis cette heure.
C. Visibilité et partage
- Un membre voit les ramassages manuels et ceux issus de la roulette, même s'il n'est pas le bénéficiaire.
- Les détails (montant, date, moyen, remarque) sont cohérents avec Neon.
- Le lien WhatsApp contient le reçu correspondant.
D. Immuabilité
- UPDATE, DELETE et TRUNCATE sur manual_collections et manual_collection_adjustments doivent échouer avec APPEND_ONLY.
- Une correction passe par une nouvelle régularisation signée et justifiée.
E. Échéances
- Vérifier les calculs DAY, WEEK et MONTH avec une date d'effet connue, paiements égaux, inférieurs et supérieurs à l'attendu.
- Confirmer l'affichage séparé si plusieurs fréquences sont actives.

LIMITES RESTANTES
- La synchronisation de la roulette utilise une actualisation HTTP toutes les 2 secondes, pas encore un canal WebSocket/SSE persistant. Les clients déjà connectés calculent l'animation sur la même heure Neon ; un appareil qui reçoit le tirage après sa fin affiche directement le bénéficiaire.
- La présence est basée sur un heartbeat HTTP et une fenêtre de 60 secondes, pas encore sur WebSocket/Realtime.
- Le logo est fourni par URL HTTPS ou chemin local ; l'envoi/stockage de fichier image depuis l'interface admin reste à livrer.
- L'échéancier individuel fondé sur les parts et les règles de prorata restent à livrer.
- Les liens WhatsApp ouvrent le partage natif ; aucun message n'est envoyé automatiquement.

VALIDATION
Le code a été contrôlé pour la syntaxe TypeScript/TSX. L'environnement de génération ne contient pas les dépendances de votre projet et ne dispose pas de votre connexion Neon : le typecheck complet, l'exécution SQL et les tests d'intégration doivent être confirmés dans votre Termux et votre base, sans toucher aux dépendances déjà installées.
F. Présence et identité
- Depuis un compte membre connecté sur / ou /suivi, vérifier qu'un heartbeat est envoyé toutes les 20 secondes.
- Depuis /gestion, le membre apparaît avec le voyant vert ; après fermeture de session / arrêt du navigateur, il disparaît au plus tard après 60 secondes.
- Un membre suspendu/archivé n'est plus affiché en ligne et ne peut pas actualiser sa présence.
- Modifier le nom du site, le nom de l'agent et le logo ; vérifier la visibilité dans /gestion et /suivi.
- Refuser une URL de logo javascript:, http: ou un protocole autre que HTTPS ; accepter un chemin local /logo.png.
- Partager un reçu individuel et le récapitulatif groupe ; vérifier l'encodage du texte dans WhatsApp.
