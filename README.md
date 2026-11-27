# Audencia – Suivi budgétaire marketing

Application web qui lit un classeur Excel budgétaire, agrège les données par
service marketing et les affiche dans un dashboard sobre, institutionnel,
exportable en PDF — à la charte Audencia.

- **Backend**  : PHP 8.1+ — lecture en streaming (openspout), cache fichier JSON
- **Frontend** : HTML + JavaScript vanilla — aucun build, aucun framework
- **Export**   : PDF généré côté navigateur (html2canvas + jsPDF)

---

## 1. Pré-requis serveur

- PHP **8.1+** avec les extensions : `intl`, `zip`, `simplexml` (standards sur tout hébergement moderne)
- Pas de base de données, pas de Composer à installer (le dossier `vendor/` est inclus)

## 2. Structure de déploiement

```
/votre-dossier-web/
├── php-app/          ← racine du vhost Apache/Nginx
│   ├── index.html
│   ├── api/
│   ├── assets/
│   ├── cache/        ← doit être accessible en écriture par le serveur web
│   ├── lib/
│   └── vendor/
└── data/             ← déposez votre fichier .xlsx ici
    └── Gestion budgétaire DMC DCA Maquette 2026.xlsx
```

Le dossier `data/` doit être **au même niveau** que `php-app/` (un niveau au-dessus).

## 3. Source du fichier Excel

Le backend résout la source dans cet ordre de priorité :

1. **`BUDGET_FILE_URL`** — URL téléchargeable du classeur (ex. lien SharePoint/OneDrive).
   Jeton d'authentification optionnel via **`BUDGET_FILE_TOKEN`** (`Authorization: Bearer …`).
2. **`BUDGET_FILE_PATH`** — chemin absolu local vers le fichier.
3. **`data/*.xlsx`** — classeur le plus récent dans le dossier `data/` (mode par défaut).

Variables d'environnement dans un fichier `.env` à la racine du projet (au-dessus de `php-app/`) :

```
BUDGET_FILE_PATH=/chemin/absolu/vers/budget.xlsx
# ou
BUDGET_FILE_URL=https://...
BUDGET_FILE_TOKEN=mon-token
```

## 4. Installation sur un serveur Apache/Nginx

### Apache

```apache
<VirtualHost *:80>
    ServerName budget.audencia.com
    DocumentRoot /var/www/budget/php-app

    <Directory /var/www/budget/php-app>
        AllowOverride All
        Require all granted
    </Directory>
</VirtualHost>
```

Droits sur le cache :
```bash
chown www-data:www-data /var/www/budget/php-app/cache
chmod 775 /var/www/budget/php-app/cache
```

### Nginx

```nginx
server {
    listen 80;
    server_name budget.audencia.com;
    root /var/www/budget/php-app;
    index index.html;

    location /api/ {
        try_files $uri $uri/ =404;
        fastcgi_pass unix:/run/php/php8.1-fpm.sock;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        include fastcgi_params;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

## 5. Test rapide en local (PHP intégré)

```bash
cd php-app
php -S localhost:8080
# Ouvrir http://localhost:8080
```

## 6. Utilisation

1. **Premier chargement** : parsing du fichier Excel (~20 s selon la taille) puis mise en cache automatique.
2. **Chargements suivants** : réponse instantanée depuis le cache JSON.
3. **Mise à jour du fichier Excel** : remplacez le `.xlsx` dans `data/` — le cache se régénère automatiquement au prochain chargement.
4. **Filtres** : Global ou par service, bascule instantanée.
5. **Export PDF** : logo, KPIs, barre d'avancement, tableau de détail.

---

## Modèle de données

Seuls **deux onglets** sont lus, tous les autres sont ignorés :

### Onglet `CONSO` — consommé / fléché

| Donnée   | Source (détection par en-tête)       |
|----------|--------------------------------------|
| Service  | colonne **« Service »** ou **« Pôle »** |
| Partie   | colonne **« Partie »**              |
| Ensemble | colonne **« Ensemble »**            |
| Consommé | colonne **« CONSOMME »**            |
| Fléché   | colonne **« FLECHE »**              |

### Onglet `BUDGET` — budget dédié

| Donnée       | Source                                                        |
|--------------|---------------------------------------------------------------|
| Service      | colonne **« Service »** ou **« Pôle »**                      |
| Budget dédié | colonne **« FORECAST AU 2 JUIN - VIRGINIE »** (sinon colonne S) |

### Services autorisés (liste blanche)

`Social Media`, `Webmarketing`, `Relations Presse`, `Audiovisuel`, `Event`,
`Marketing France`, `Marketing International`, `Marketing Entreprise`,
`Com et Marketing transverse`, `Com institutionnelle`.

Comparaison tolérante à la casse et aux accents. Alias connus :
`EVENTS`→`Event`, `PRESSE`→`Relations Presse`, `Réseaux sociaux`→`Social Media`…

### Calculs

```
Reste à dépenser = Budget dédié − Consommé − Fléché
Avancement       = (Consommé + Fléché) / Budget dédié
```

---

## Endpoints API

`GET api/health.php` → ping + source courante.

`GET api/budget.php` → JSON agrégé :

```jsonc
{
  "source": "Local (budget.xlsx)",
  "fileUpdatedAt": "2026-11-27T…",
  "generatedAt": "…",
  "cacheUsed": false,
  "global": { "budgetDedie": 4491838, "consomme": …, "fleche": …, "resteADepenser": …, "avancement": … },
  "services": [
    {
      "service": "Relations Presse",
      "budgetDedie": …, "consomme": …, "fleche": …, "resteADepenser": …,
      "lignesDetail": [ { "partie": "…", "ensemble": "…", "consomme": …, "fleche": … } ]
    }
  ],
  "warnings": [],
  "stats": {
    "consoRowsKept": 357, "consoRowsParsed": 846,
    "budgetRowsKept": 131, "budgetRowsParsed": 254,
    "consoColumns": { "service": "Q", "partie": "N", "consomme": "U", "fleche": "V" },
    "budgetColumns": { "budgetDedie": "S", "budgetDedieSource": "header" },
    "servicesDetected": 10
  }
}
```

---

## Architecture

```
budget/
├── data/                    ← fichier .xlsx (non versionné)
└── php-app/
    ├── index.html           ← interface (HTML + JS vanilla, Sora font)
    ├── api/
    │   ├── budget.php       ← endpoint principal (cache + parsing)
    │   └── health.php       ← health check
    ├── assets/
    │   ├── app.js           ← logique UI (filtres, KPIs, accordéon, PDF)
    │   ├── styles.css       ← charte Audencia (navy/beige, dark mode)
    │   └── logo-audencia.JPG
    ├── cache/
    │   └── budget.json      ← cache JSON (généré automatiquement)
    ├── lib/
    │   ├── Source.php       ← résolution source + lecture noms onglets
    │   ├── ExcelParser.php  ← parsing CONSO/BUDGET (openspout streaming)
    │   └── Cache.php        ← cache fichier JSON
    ├── vendor/              ← dépendances PHP (openspout, inclus)
    ├── composer.json
    └── composer.lock
```

---

## Performance

- **Lecture en streaming** (openspout) : 30 MB de RAM pour un fichier de 23 MB (100 MB décompressé)
- **Premier parsing** : ~20 secondes
- **Requêtes suivantes** : instantané (cache JSON, invalidé automatiquement si le fichier change)
