# Rclone

[rclone](https://rclone.org/) copie et synchronise des fichiers entre vos
disques et quelque 70 stockages cloud (Google Drive, OneDrive, Dropbox, S3, un
NAS…). Cette intégration relie Gladys au **contrôle à distance** de rclone : un
appareil indique si un transfert est en cours, sa vitesse, ce qui a été
transféré, les erreurs et la dernière tâche ; chaque distant dont le stockage
donne son espace devient un appareil avec son espace utilisé, libre et total.
Les scènes peuvent réagir quand une tâche réussit ou échoue, une scène ou le
tableau de bord peut lancer l'un des trois transferts que vous définissez, et
un widget résume le tout.

Testée contre un vrai rclone 1.76 (image Docker `rclone/rclone`, `rclone rcd`
avec deux distants locaux et un distant S3) : copies et synchros lancées depuis
une scène et depuis le widget, une synchro suivie pendant qu'elle tourne, une
tâche lancée par un autre client, une copie dont le dossier n'existe pas,
rclone redémarré pendant une tâche, un mauvais mot de passe et une adresse où
rien ne répond. Développée sans vrai Gladys : vos retours sont les bienvenus
sur [les issues](https://github.com/guim31/gladys-rclone/issues).

## Ce qu'il vous faut

- Gladys Assistant 5.1.0 ou plus récent.
- Un rclone récent (testé avec la 1.76), lancé avec son contrôle à distance et
  joignable depuis la machine de Gladys (port 5572 par défaut), par exemple :

  ```
  rclone rcd --rc-addr=0.0.0.0:5572 --rc-user=gladys --rc-pass=…
  ```

  `rclone rcd` sert le contrôle à distance seul. Toute autre commande rclone le
  prend aussi avec `--rc` (un `rclone mount … --rc --rc-addr=…` par exemple) :
  l'intégration montre alors les transferts de cette commande. L'image Docker
  `rclone/rclone` prend les mêmes options.

- Les distants configurés dans rclone (`rclone config`) : l'intégration s'en
  sert, elle ne les crée pas.

L'intégration lit rclone toutes les minutes par défaut (toutes les 10 secondes
pendant une tâche), et l'espace des distants toutes les 30 minutes : l'espace
interroge le stockage lui-même, une API cloud pour la plupart, et compte dans
ses quotas.

## Prise en main

### 1. Lancer le contrôle à distance

Sans `--rc-user` ni `--rc-pass`, rclone refuse la plupart des méthodes ; avec
`--rc-no-auth`, quiconque atteint le port peut utiliser vos distants :
seulement sur un réseau de confiance. Le contrôle à distance parle en HTTP
simple, sauf si on lui donne un certificat (`--rc-cert`, `--rc-key`).

### 2. Configurer l'intégration

Dans Gladys, **Intégrations → Rclone → Configuration** :

- **Adresse de rclone** : `http://192.168.1.2:5572` par exemple. Une adresse
  seule (`192.168.1.2`) veut dire `http://` sur le port 5572.
- **Nom d'utilisateur** et **Mot de passe** : le `--rc-user` et le `--rc-pass`
  de rclone. Vides avec `--rc-no-auth`.
- **Intervalle de rafraîchissement** : 30 secondes, 1 minute (par défaut) ou
  5 minutes. rclone oublie une tâche finie au bout d'une minute : une tâche
  lancée ailleurs que dans Gladys et plus courte que l'intervalle peut passer
  inaperçue.
- **Langue des noms** : langue des noms des fonctionnalités, de la dernière
  tâche et des résultats de scène.

**Tester la connexion** lit rclone et résume : sa version, le nombre de
distants et de tâches en cours.

### 3. Définir les transferts

Jusqu'à trois transferts, chacun avec :

- **nom** : affiché sur le bouton du widget et dans les scènes (« Transfert 1 »
  s'il est vide) ;
- **mode** : _Copie_ (ne supprime rien) ou _Synchro_ (rend la destination
  identique à la source, et supprime donc à destination les fichiers que la
  source n'a pas) ;
- **source** et **destination** : comme rclone les prend, `distant:chemin`
  (`gdrive:Sauvegarde/photos`) ou un chemin sur la machine de rclone
  (`/srv/photos`).

Une synchro ne se lance que si **Autoriser la synchro** est activé : désactivé
par défaut.

### 4. Ajouter les appareils

Dans l'onglet **Découverte**, ajoutez l'appareil « Rclone » et les distants à
suivre. Les déclencheurs de scène fonctionnent sans rien ajouter.

## Les appareils

L'appareil « Rclone » :

| Fonctionnalité     | Valeur                                                       |
| ------------------ | ------------------------------------------------------------ |
| Transfert en cours | 1 pendant qu'un fichier est transféré ou qu'une tâche tourne |
| Vitesse            | vitesse actuelle des transferts, en Mo/s                     |
| Transféré          | données transférées depuis le démarrage de rclone, en Mo     |
| Erreurs            | erreurs depuis le démarrage de rclone                        |
| Tâches en cours    | copies et synchros en cours                                  |
| Dernière tâche     | « Réussie · 23/12 15:03 · Photos », ou « En échec · … · … »  |

Chaque distant dont le stockage donne son espace (Google Drive, OneDrive,
Dropbox, Box, pCloud, un disque local, SFTP avec `df`… ni S3 ni Backblaze B2),
avec seulement les valeurs que donne son stockage :

| Fonctionnalité | Valeur |
| -------------- | ------ |
| Espace utilisé | en Go  |
| Espace libre   | en Go  |
| Espace total   | en Go  |

## Tableau de bord

Le widget **Rclone** affiche les **Tâches en cours** et la **Vitesse**, la
**Dernière tâche** (en vert ou en rouge), l'espace libre de chaque distant (en
orange sous 10 %), un bouton par transfert (une synchro seulement si elle est autorisée, et elle
demande confirmation)
et **Actualiser**. Ses réglages masquent les distants ou les boutons de
transfert.

## Scènes

### Déclencheurs

- **Une tâche réussit** : une copie ou une synchro se termine sans erreur.
  Informations : transfert (1, 2, 3, ou `other` pour une tâche lancée
  ailleurs), nom, mode, source, destination, durée en secondes, fichiers
  transférés, taille transférée.
- **Une tâche échoue** : une copie ou une synchro se termine en erreur, ou est
  perdue parce que rclone a redémarré. Informations : les six premières, le
  message d'erreur de rclone, le nombre d'erreurs.

Chaque déclencheur peut se limiter à certains transferts, ou aux tâches
lancées ailleurs (vide : toutes).

Les tâches lancées ailleurs que dans Gladys (interface web de rclone, un
script) comptent quand une lecture les voit en cours ; une tâche qui se termine
sans rien transférer, vérifier ni supprimer (une liste de fichiers, par
exemple) n'est pas annoncée.

### Actions

- **Lancer un transfert** : lance en arrière-plan le transfert 1, 2 ou 3 et
  donne le numéro de la tâche et le nom. Sa fin déclenche **Une tâche réussit**
  ou **Une tâche échoue**. Refusé (en rouge) pour un transfert sans source ou
  sans destination, une synchro quand **Autoriser la synchro** est désactivé,
  ou un transfert déjà en cours.

### Idées de scènes

- Chaque nuit à 2 h → **Lancer un transfert** « Photos » ; **Une tâche
  échoue** → envoyer un message avec le nom et le message d'erreur.
- **Une tâche réussit** pour le transfert 2 → notifier avec la taille
  transférée.
- Quand personne n'est à la maison, lancer la sauvegarde des documents.

## Dépannage

- **« rclone ne répond pas »** : vérifiez l'adresse et le port depuis la
  machine de Gladys, et que rclone écoute le réseau
  (`--rc-addr=0.0.0.0:5572`, pas `localhost:5572`).
- **« nom d'utilisateur ou mot de passe refusé par rclone »** : saisissez de
  nouveau le `--rc-user` et le `--rc-pass`.
- **« lancez rclone avec --rc-user et --rc-pass (ou --rc-no-auth) »** : rclone
  tourne sans authentification ; ajoutez-les à sa commande.
- **Une tâche échoue avec « didn't find section in config file »** : le
  distant de la source ou de la destination n'existe pas dans la configuration
  de rclone.
- **Un distant manque dans Découverte** : son stockage ne donne pas son espace
  (S3, B2…), ou n'a pas pu être lu : voyez les logs.
- **Une tâche lancée ailleurs n'a pas été annoncée** : elle s'est terminée
  entre deux lectures ; choisissez un intervalle de rafraîchissement plus
  court.
- Pour en voir plus, passez la variable `LOG_LEVEL` de l'intégration à `debug`.

## Limites

- Un rclone par intégration, trois transferts.
- L'intégration ne configure ni rclone ni ses distants, et n'arrête pas une
  tâche.
- Un rclone ancien qui ne liste pas ses tâches en cours (`runningIds` de
  `job/list`) ne permet de suivre que les transferts lancés par l'intégration.
- rclone garde ses tâches et ses totaux en mémoire : ils repartent de zéro à
  son redémarrage, et une tâche interrompue alors est annoncée en échec.
- Sans lien avec rclone. Signalez un problème ou une idée sur
  [les issues](https://github.com/guim31/gladys-rclone/issues).
