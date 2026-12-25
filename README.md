# Le Brief

[Lire Le Brief](https://lhermyne.github.io/L-Hermyne-Actu/) · [Liste X](https://x.com/i/lists/1896274078501126399) · [Déploiements](https://github.com/lhermyne/L-Hermyne-Actu/actions/workflows/site.yml)

| Heure de Paris | Publication |
| --- | --- |
| 20 h | Bilan des 24 dernières heures. Le nouveau brief remplace le précédent et efface le complément. |
| 8 h | Nouveaux sujets, ajouts et corrections depuis 20 h la veille. Le brief du soir reste lisible. |

Le soir, sept sujets essentiels ouvrent une édition visant 10 minutes de lecture et 17 avec les détails. Les horaires correspondent au début de la rédaction. La vérification et la mise en ligne prennent ensuite quelques minutes.

## Où intervenir

- `site/` contient toute la page publique. La maquette lit `brief.json` et `update.json`. Un ajout est affiché uniquement sur le brief auquel il se rapporte.
- [Rédaction](redaction/README.md) décrit les commandes et le format des éditions. [Répertoire des sources](redaction/SOURCES.md).
- [Collecte](COLLECTE.md) décrit les scripts Node.js en racine, leurs fonctions dans `lib/` et les fichiers glissants de `data/`. Le collecteur local et le workflow de secours restent indépendants de la rédaction.
- `.github/workflows/site.yml` publie uniquement `site/` sur GitHub Pages après un changement de la page sur main. Un changement de données brutes seul ne déclenche aucune publication.

## Fonctionnement

Le Planificateur de tâches Windows lance la rédaction sans ouvrir l’application Codex. Le programme lit le dépôt, recherche et recoupe les faits, rédige en français puis exécute les contrôles de publication. Le poste doit être allumé et connecté, avec la session Windows ouverte et les accès au lanceur Codex et à GitHub valides. Les éditions utilisent le forfait ChatGPT du lanceur. Le dépôt seul ne rédige pas les articles. Le site reste accessible lorsque le PC est éteint.

Le volume annoncé correspond aux posts distincts collectés dans la période, y compris les reprises. Une alerte indique les lacunes connues. La purge à 24 h concerne les fichiers courants. Les anciens commits du dépôt public restent consultables dans l’historique Git.

Pour tester les règles de publication avec Node.js 22 ou ultérieur, lancer `node --test redaction/edition.test.mjs`.
