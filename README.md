# QuickNote

QuickNote permet de saisir une idée depuis la barre d’outils du navigateur, puis de la retrouver et de la mettre en forme dans un espace plus grand. Les notes sont conservées dans le profil du navigateur.

## Installation

1. Dans **Releases**, télécharge `QuickNote-6.0.4.zip` et extrais le dossier **QuickNote** à un emplacement que tu peux conserver.
2. Ouvre la page des extensions de ton navigateur Chromium (par exemple `chrome://extensions`), puis active le **Mode développeur**.
3. Clique sur **Charger l’extension non empaquetée** et sélectionne le dossier contenant `manifest.json`. Épingle QuickNote pour accéder à la saisie rapide.

Le ZIP contient l’extension compilée. Node.js est uniquement nécessaire pour travailler sur les sources. Pour mettre à jour une installation, sauvegarde tes notes, conserve le même profil et le même chemin de dossier, remplace les fichiers puis clique sur **Recharger**.

## Prendre et organiser des notes

- **Popup rapide** — écris ton brouillon et enregistre la note. Le sélecteur de catégorie apparaît dès que tu as créé ta première catégorie.
- **Gestionnaire** — retrouve une note, crée tes catégories et utilise la barre d’édition pour ajouter des titres, des listes ou des liens.
- **Tableau de bord** — organise tes notes, exporte une sélection et retrouve les éléments supprimés dans la corbeille.

Au premier lancement, choisis l’anglais, le français ou l’espagnol. Dans les paramètres, tu peux ensuite changer de langue, de thème, de couleur d’accent et de taille de texte, régler le tri ou activer le compteur de mots et la correction orthographique du navigateur.

## Sauvegarder et transférer

Pour transférer quelques notes dans un autre profil, sélectionne-les dans le tableau de bord, exporte-les en **.qnbak**, puis ouvre **Importer** dans le profil de destination. Choisis le fichier, sélectionne **Fusionner** et confirme. Les catégories et la mise en forme accompagnent les notes. En cas de conflit, l’option pour ignorer laisse de côté les notes dont l’identifiant existe déjà.

Pour copier toute la bibliothèque, utilise **Sauvegarder**. La sauvegarde complète inclut également la corbeille, le brouillon, le thème et les préférences. **Restaurer la bibliothèque** remplace les données du profil après confirmation. Garde une copie externe avant de désinstaller QuickNote. Les fichiers de sauvegarde sont lisibles en clair.

Pour partager une note à lire, le tableau de bord propose aussi les formats PDF, HTML, Markdown, TXT, RTF, CSV, XML et JSON. Pour conserver une note éditable avec ses catégories, privilégie le format .qnbak. Si le PDF nécessite une police du système, QuickNote propose un aperçu à imprimer.

## Confidentialité

QuickNote stocke les notes dans IndexedDB et ne demande aucun compte. L’extension ne comporte pas de télémétrie ni de synchronisation distante. Sa seule permission déclarée est `storage`, utilisée notamment pour la récupération de données et l’aperçu PDF. Les liens que tu choisis d’ouvrir dans un document exporté mènent à leurs sites respectifs.

## Développement

Depuis la racine du dépôt, avec Node.js 22 et npm :

```sh
npm ci
npm run build
npm test
```

Charge ensuite `extension/` comme extension non empaquetée. Ce dossier contient le manifeste, les trois interfaces et le service worker. Les entrées de compilation de l’éditeur et du moteur PDF sont dans `src/`. Les tests sont dans `tests/`.

## Licence

QuickNote est développé par **Nexora 444** et distribué sous licence MIT (voir `LICENSE`). Les notices des bibliothèques et des polices figurent dans `extension/licenses/` et à côté du module PDF. Dans le ZIP installable, ces fichiers se trouvent directement sous `QuickNote/`.
