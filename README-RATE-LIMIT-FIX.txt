Correctif PostgreSQL 42P08 — rate limit

Fichier à remplacer :
  src/lib/rate-limit.ts

Cause : le paramètre $3 était utilisé à la fois pour alimenter window_kind
(dont le type est déduit depuis la colonne cible, éventuellement un ENUM)
et dans lower($3), qui exige du texte. PostgreSQL renvoyait SQLSTATE 42P08.

Correction : $3 ne sert plus qu'à insérer rule.window dans window_kind.
L'unité de date_trunc est choisie côté serveur parmi les deux constantes
"minute" et "hour" selon le type Rule.window. Le paramètre $4 est
explicitement casté en integer.

Installation Termux :
  cd ~/tontine-module-2-starter
  mkdir -p backup-rate-limit
  cp src/lib/rate-limit.ts backup-rate-limit/rate-limit.ts.before
  unzip -o ~/storage/downloads/tontine-rate-limit-42p08-fix.zip -d .
  npm run typecheck
  npm run dev

Ne pas supprimer node_modules, package-lock.json ou .env.
Aucune migration SQL et aucune dépendance ne sont nécessaires.

Toutes les routes qui appellent enforceRateLimit bénéficient automatiquement
  - POST /api/auth/login       -> policy "login"
  - POST /api/auth/register    -> policy "register"
  - POST /api/admin/otp        -> policy "adminOtp"

Les compteurs déjà enregistrés dans tontine.rate_limit_buckets sont conservés.
