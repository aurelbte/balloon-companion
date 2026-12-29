# Rotation des accès OpenAIP Europe

Procédure à exécuter uniquement après autorisation. Garder la publication automatique désactivée. Conserver le plafond de 5 609 115 octets et le cron de 04 h 17 UTC avec 12 heures de grâce.

## Préparation

1. Vérifier la présence de la sonde temporaire sur main, les protections des environnements et l’absence de run actif ou en attente. Choisir un créneau hors cron. Conserver OPENAIP_EUROPE_SCHEDULE_ENABLED=1, OPENAIP_EUROPE_SCHEDULE_VERIFY_READ=1 et OPENAIP_EUROPE_EXCLUDE_RU=0. Laisser OPENAIP_EUROPE_SCHEDULE_PUBLISH, OPENAIP_EUROPE_WRITE_APPROVED et OPENAIP_EUROPE_PROBE_APPROVED absentes. Relever les pointeurs publics R2 et Vercel.
2. Inventorier les anciens jetons par nom, propriétaire, date, droits et consommateurs. Examiner les autres projets, workflows, scripts, tâches locales, sauvegardes et gestionnaires de secrets. Vérifier les traces d’usage disponibles. Une absence de trace ne prouve pas l’absence de dépendance. Garder les deux anciens jetons actifs pendant la validation.
3. Dans Cloudflare, ouvrir R2 Object Storage → Overview → Account Details → API Tokens → Manage. Créer deux jetons de compte distincts, Balloon Companion OpenAIP Auto et Balloon Companion OpenAIP Scheduled, avec un suffixe daté. Choisir Object Read & Write uniquement sur balloon-companion-osm. Vérifier la durée de validité et la compatibilité des restrictions avec les runners GitHub. Refuser les droits administrateur et l’accès à tous les buckets.
4. Enregistrer immédiatement les deux paires Access Key ID et Secret Access Key dans un coffre sécurisé distinct par rôle. Conserver les références des jetons et leur affectation. Le secret n’est affiché qu’à la création. Ne jamais utiliser un fichier du dépôt, un argument de commande ou une conversation.

## Empreintes et remplacement

Calculer séparément l’empreinte de chaque Access Key ID sur le Mac. La saisie est masquée, la sortie va au presse-papiers.

```bash
python3 -c 'import getpass,hashlib,subprocess; value=getpass.getpass("Access Key ID : "); assert value and value==value.strip(); subprocess.run(["pbcopy"],input=hashlib.sha256(value.encode()).hexdigest().encode(),check=True)'
```

Dans GitHub → Settings → Secrets and variables → Actions → Secrets, créer OPENAIP_PROBE_AUTO_SHA256 et OPENAIP_PROBE_SCHEDULED_SHA256 avec les empreintes correspondantes. Vider le presse-papiers après chaque collage avec `pbcopy </dev/null`.

Dans Settings → Environments, remplacer les deux secrets OPENAIP_EUROPE_R2_ACCESS_KEY_ID et OPENAIP_EUROPE_R2_SECRET_ACCESS_KEY ensemble, hors exécution. Vérifier les dates des deux mises à jour avant tout lancement.

1. Scheduled → openaip-europe-write-scheduled. Attendre le prochain cron avec la sonde de lecture activée. Exiger 47 pays, READY ou UNCHANGED, relayCompatible:true, R2_READ_VERIFIED, publicationPerformed:false et réception Healthchecks. Un dry-run manuel ne valide pas ce jeton. Ne passer à Auto qu’après validation complète du cron.
2. Auto → openaip-europe-write. Lancer OpenAIP Europe sur main en mode verify-r2-read, avec approbation manuelle. Exiger R2_READ_VERIFIED et publicationPerformed:false. Arrêter en cas d’échec.

## Sonde et nettoyage

Après autorisation supplémentaire, définir OPENAIP_EUROPE_PROBE_APPROVED=1 uniquement dans l’environnement planifié. Lancer Temporary OpenAIP R2 access probe sur main avec authorize coché. Approuver le job manuel. Exiger Auto, Scheduled, POINTERS_UNCHANGED et PROBE_VERIFIED. Retirer l’autorisation temporaire dès la fin, même en cas d’échec.

Le seul PUT conditionnel vise un NOTICE.txt aléatoire. Un accusé perdu donne lieu à une seule relecture authentifiée. En cas de PREEXISTING_DO_NOT_DELETE, de résultat incomplet ou de doute, conserver l’objet. PROBE_KEY seul ne vaut jamais permission de nettoyage.

Seul un run intégralement réussi avec CLEANUP_KEY, OBJECT_ETAG et OBJECT_SHA256 permet d’envisager le nettoyage. Vérifier indépendamment la clé, les octets et l’ETag. Utiliser uniquement une suppression conditionnelle sur cet ETag avec un accès existant distinct, si disponible et autorisée. Si cette garantie manque, conserver l’objet. Aucun nouveau droit de suppression. Vérifier les pointeurs après intervention.

## Repli et retrait

En cas d’échec, arrêter la rotation, retirer l’autorisation de sonde, garder les anciens jetons actifs et vérifier les runs et pointeurs. Ne pas relancer une écriture. Si une ancienne paire est disponible et identifiée avec certitude, restaurer les deux secrets ensemble et refaire la vérification en lecture seule. GitHub ne restitue pas les secrets précédents. Sans paire fiable, corriger la nouvelle paire depuis le coffre ou créer un remplacement distinct sous autorisation. Un ancien jeton actif seul ne permet pas de restaurer les secrets.

Après validation complète, confirmer que chaque ancien jeton est sans consommateur restant. Attendre la fin des usages temporaires en cours. Révoquer les anciens jetons un à un, sous autorisation séparée, avec vérification des accès et des dépendances après chaque révocation. En cas de doute, suspendre la révocation. Une révocation est irréversible.

Retirer les deux empreintes GitHub et la variable temporaire. Retirer par PR le workflow de sonde, son script, ses tests, leur entrée CI et les adaptations temporaires du signataire. Conserver le runbook permanent et sa grâce de douze heures. La publication automatique nécessite une décision distincte.
