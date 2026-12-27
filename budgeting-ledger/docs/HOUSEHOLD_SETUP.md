# Setting up your household cloud

This guide is for the person who creates the household (the **owner**). You do it once, and it takes about 15 minutes. A computer is easier than a phone for steps 1 to 5. The other people in the household do not need any of this: they get an invite from you.

Everything here is free. You need a Google account and no credit card.

You can stop at any time. The app remembers where you were.

## 1. Create a Firebase project
1. Open <https://console.firebase.google.com> and sign in with your Google account.
2. Choose **Create a project** (or **Add project**) and give it a name, for example `my-budget`.
3. Turn **off** Gemini and Google Analytics when you are asked. The app does not use them.
4. Stay on the free **Spark** plan.

Use a new project for this. A project can hold one household only, also after you end it.

## 2. Create the database
1. In the menu, open **Firestore Database** and choose **Create database**.
2. Pick the **location** closest to you. It is preset to the United States and **cannot be changed later**.
3. Choose **production mode**.

## 3. Publish the security rules
These rules decide who may read and write. Without them the app does not work.
1. In the app, tap **Copy the security rules** and send the text to your computer, or copy it from [firestore.rules](../firebase/firestore.rules).
2. In Firestore Database, open the **Rules** tab.
3. Delete everything there, paste the rules and choose **Publish**.

New rules need up to a few minutes until they work everywhere.

## 4. Turn on email sign-in
1. In the menu, open **Authentication** and choose **Get started**.
2. Under **Sign-in method**, choose **Email/Password**.
3. Turn on the first switch only, not "Email link", and save.

## 5. Copy the web app config
1. Open **Project settings** (the gear), tab **General**.
2. Under **Your apps**, choose the web icon `</>`. Give the app any name. You do not need Firebase Hosting.
3. Copy the block that starts with `const firebaseConfig`. All of it is fine; the app finds what it needs.

This block is not a secret. The security rules decide who gets in.

## 6. Back in the app
Paste the block and tap **Check my project**. If something is missing, the app names it and shows the way there. Then you create your account, save your six words and invite the others.

**Keep the six words safe.** They are the only way back into the household on a new phone. Nobody else has them, and nobody can recover them for you.

## Ending it all
In the app, **End the household** deletes everything that was shared. The Firebase project itself stays in your Google account until you delete it: **Project settings**, **General**, **Delete project** at the bottom.
