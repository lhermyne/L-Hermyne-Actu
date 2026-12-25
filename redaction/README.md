# Rédaction du Brief

La [ligne éditoriale](ligne.md) guide le choix des informations et le style. La publication est automatique, sans signature ni prise de position attribuée à une personne. Le [répertoire des sources](SOURCES.md) sert au recoupement.

## Exécution sous Windows

Une tâche Windows lance `node redaction/automatique.mjs --publier` deux fois par jour. Le poste utilise le fuseau de Paris et une session utilisateur ouverte. L’écran peut être verrouillé. La tâche accepte un démarrage décalé si Windows manque un horaire, sans garantie de rattrapage après une longue interruption. Elle ignore un second lancement si le premier tourne encore.

Prérequis sur un nouveau poste : Node.js 22 ou ultérieur, Git avec accès en écriture au dépôt, Codex CLI installé via npm dans le profil Windows, connecté à ChatGPT. Utiliser un clone de rédaction dédié sur main. Après vérification des prérequis, exécuter une seule fois `./redaction/installer.ps1` avec PowerShell 7. Le lanceur s’appuie sur le Planificateur de tâches, sous le compte courant, sans privilèges administrateur. Le crawler conserve son propre espace de travail.

Les opérations de rédaction utilisent GPT-6 Luna, effort moyen, en mode éphémère et lecture seule. La consommation est imputée au compte ChatGPT connecté au lanceur. Le script local assure la publication Git. Les textes renvoyés par le modèle ne sont jamais exécutés.

## Étapes et contrôles

1. Le script synchronise le clone, refuse de remplacer une édition déjà publiée et fige une sélection horaire. Les bornes sont inclusives au début et exclusives à la fin. La nuit dure 11 ou 13 heures les jours de changement d’heure. Les relevés Git antérieurs permettent de compléter le début des 24 heures si besoin.
2. La première passe recherche des documents pour les sujets retenus. Chaque sujet doit comporter au moins un tweet de la fenêtre et une URL retrouvée dans les résultats de recherche. La présence du lien ne garantit pas à elle seule l’exactitude de chaque affirmation.
3. La deuxième passe rédige les textes à partir des notes. Le script associe les sources et calcule les renvois. Le soir il impose sept essentiels différents, au moins 2 090 mots visibles et 3 630 au total, dont 1 250 mots de détails au minimum. Le matin, les ajouts et corrections se limitent aux nouveautés. Aucune longueur minimale ne s’applique à la nuit.
4. Une seule reprise de rédaction est prévue après un rejet du format. Si les contrôles échouent encore, si le flux est vide ou s’il date de plus de deux heures avant le bouclage, la page précédente reste en ligne. Le matin nécessite le brief de la veille.
5. Le script envoie uniquement les JSON d’édition sur main. GitHub Pages redéploie la page. En cas de conflit avec une collecte, l’envoi est retenté. Vérifier le clone en cas de conflit éditorial ou d’échec persistant du push.

## Diagnostic

- Le dossier local ignoré `.redaction/` contient le journal d’exécution en UTC, le dernier flux, les notes et les brouillons. Le journal indique les recherches et les volumes de tokens, sans stocker les identifiants de connexion.
- `node --test redaction/edition.test.mjs` vérifie les règles sans appel au modèle.
- `node redaction/brief.mjs local` prépare une sélection hors ligne pour le dernier bouclage.
- `node redaction/automatique.mjs --essai` teste la rédaction sur la sélection préparée, sans publication. Ajouter `--notes` réutilise les notes du même créneau. Ces essais consomment du forfait.
- En cas d’indisponibilité du modèle, vérifier la connexion du lanceur et le quota du compte. La fermeture de l’application graphique ne déconnecte pas le lanceur.
