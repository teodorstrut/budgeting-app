/** firebase/firestore.rules, for "Copy rules" in the setup. A test compares the two. */
export const RULES_TEXT = `rules_version = '2';

// Budgeting Ledger household rules, version 1 (Phase 2 draft).
// Published once by the owner, in the household's own Firebase project.
service cloud.firestore {
  match /databases/{db}/documents {

    // ---- who is asking ----
    function path(p) { return /databases/$(db)/documents/$(p[0])/$(p[1]); }
    function signedIn() { return request.auth != null; }
    function isMe(uid) { return signedIn() && request.auth.uid == uid; }
    function member(uid) { return get(path(['members', uid])).data; }
    function household() { return get(path(['household', 'settings'])).data; }
    function ended() { return get(path(['household', 'status'])).data.get('endedAt', null) != null; }
    function isActive() { return signedIn() && member(request.auth.uid).status == 'active'; }
    function isOwner() { return isActive() && household().ownerUid == request.auth.uid; }
    function canManage() { return isOwner() || (isActive() && member(request.auth.uid).role == 'manager'); }

    // ---- what is written ----
    function now(field) { return request.resource.data[field] == request.time; }
    function text(value, max) { return value is string && value.size() > 0 && value.size() <= max; }
    function changed() { return request.resource.data.diff(resource.data).affectedKeys(); }

    // ---- is the project set up? (no document is ever stored here) ----
    // Reading "rules-v1" is allowed, so a refusal means these rules are not published.
    // Every other name falls through to "refused"; if it can be read, the database was left open.
    match /setup/rules-v1 {
      allow get: if true;
    }

    // ---- the household itself ----
    match /household/settings {
      function valid(d) {
        return d.keys().hasOnly(['ownerUid', 'monthStartDay', 'keyVersion', 'keyCheck', 'ownerPublicKey', 'updatedAt'])
          && d.monthStartDay is int && d.monthStartDay >= 1 && d.monthStartDay <= 28
          && text(d.keyCheck, 200)
          && text(d.ownerPublicKey, 64)
          && now('updatedAt');
      }
      allow get: if isActive();
      // The first person to create it becomes the owner. All three documents come in one step.
      allow create: if signedIn()
        && valid(request.resource.data)
        && request.resource.data.ownerUid == request.auth.uid
        && request.resource.data.keyVersion == 1
        && getAfter(path(['members', request.auth.uid])).data.role == 'owner'
        && getAfter(path(['household', 'status'])).data.keyVersion == 1;
      // Managers change the month start day.
      allow update: if canManage()
        && valid(request.resource.data)
        && changed().hasOnly(['monthStartDay', 'updatedAt']);
      // Only the owner resets the key: new number, new check, new public key, all at once.
      allow update: if isOwner()
        && valid(request.resource.data)
        && changed().hasOnly(['keyVersion', 'keyCheck', 'ownerPublicKey', 'updatedAt'])
        && changed().hasAll(['keyVersion', 'keyCheck', 'ownerPublicKey'])
        && request.resource.data.keyVersion == resource.data.keyVersion + 1
        && getAfter(path(['household', 'status'])).data.keyVersion == request.resource.data.keyVersion;
    }

    // What former members and people who wait for approval may know: was the key reset, did the household end?
    match /household/status {
      allow get: if signedIn();
      allow create: if signedIn()
        && request.resource.data.keys().hasOnly(['keyVersion'])
        && getAfter(path(['household', 'settings'])).data.ownerUid == request.auth.uid;
      allow update: if isOwner()
        && changed().hasOnly(['keyVersion'])
        && getAfter(path(['household', 'settings'])).data.keyVersion == request.resource.data.keyVersion;
      allow update: if isOwner()
        && changed().hasOnly(['endedAt'])
        && !ended()
        && now('endedAt');
    }

    // ---- asking to join (also: an active member who needs the key on a new phone) ----
    match /join_requests/{uid} {
      allow get: if isMe(uid) || isOwner();
      allow list: if isOwner();
      allow create, update: if isMe(uid)
        && request.auth.token.email_verified == true
        && request.resource.data.keys().hasOnly(['email', 'displayName', 'publicKey', 'createdAt'])
        && request.resource.data.email == request.auth.token.email
        && text(request.resource.data.displayName, 60)
        && text(request.resource.data.publicKey, 64)
        && now('createdAt')
        && !ended();
      allow delete: if isMe(uid) || isOwner();
    }

    // ---- people ----
    match /members/{uid} {
      function request_() { return get(path(['join_requests', uid])).data; }
      // Without a request this refuses too, because there is nothing to compare with.
      function sameNameAsAsked() {
        return request.resource.data.displayName == request_().displayName
          && request.resource.data.email == request_().email;
      }
      function approved(d) {
        return d.role in ['manager', 'member']
          && d.status == 'active'
          && text(d.encryptedKey, 200)
          && now('updatedAt');
      }

      allow get: if isActive() || isMe(uid);
      allow list: if isActive();

      // The owner's own entry, together with the new household.
      allow create: if isMe(uid)
        && getAfter(path(['household', 'settings'])).data.ownerUid == uid
        && request.resource.data.keys().hasOnly(['email', 'displayName', 'role', 'status', 'updatedAt'])
        && request.resource.data.role == 'owner'
        && request.resource.data.status == 'active'
        && request.resource.data.email == request.auth.token.email
        && text(request.resource.data.displayName, 60)
        && now('updatedAt');
      // The owner approves somebody who asked.
      allow create: if isOwner()
        && !ended()
        && approved(request.resource.data)
        && sameNameAsAsked()
        && request.resource.data.keys().hasOnly(['email', 'displayName', 'role', 'status', 'encryptedKey', 'updatedAt']);
      // The owner approves somebody again: after leaving, after a key reset, or on a new phone.
      allow update: if isOwner()
        && uid != request.auth.uid
        && !ended()
        && resource.data.status != 'deleted'
        && approved(request.resource.data)
        && sameNameAsAsked()
        && changed().hasOnly(['email', 'displayName', 'role', 'status', 'encryptedKey', 'transactionsDeletedAt', 'updatedAt']);
      // The owner gives or takes manager rights.
      allow update: if isOwner()
        && uid != request.auth.uid
        && resource.data.status == 'active'
        && changed().hasOnly(['role', 'updatedAt'])
        && request.resource.data.role in ['manager', 'member']
        && now('updatedAt');
      // The owner removes somebody.
      allow update: if isOwner()
        && uid != request.auth.uid
        && resource.data.status == 'active'
        && changed().hasOnly(['status', 'encryptedKey', 'updatedAt'])
        && request.resource.data.status == 'removed'
        && !('encryptedKey' in request.resource.data)
        && now('updatedAt');
      // The owner notes that a former member's transactions were deleted.
      allow update: if isOwner()
        && resource.data.status != 'active'
        && changed().hasOnly(['transactionsDeletedAt', 'updatedAt'])
        && now('transactionsDeletedAt')
        && now('updatedAt');

      // People change their own name and note how far they cleaned up.
      allow update: if isMe(uid)
        && resource.data.status == 'active'
        && changed().hasOnly(['displayName', 'deletionsClearedBefore', 'updatedAt'])
        && text(request.resource.data.displayName, 60)
        && (!('deletionsClearedBefore' in changed()) || request.resource.data.deletionsClearedBefore <= request.time)
        && now('updatedAt');
      // People leave by themselves. The owner cannot, unless the household has ended.
      allow update: if isMe(uid)
        && (resource.data.role != 'owner' || ended())
        && resource.data.status == 'active'
        && changed().hasOnly(['status', 'encryptedKey', 'updatedAt'])
        && request.resource.data.status == 'left'
        && !('encryptedKey' in request.resource.data)
        && now('updatedAt');
      // People delete their account, also after they left or were removed. Name and email must be gone.
      allow update: if isMe(uid)
        && (resource.data.role != 'owner' || ended())
        && changed().hasOnly(['email', 'displayName', 'status', 'encryptedKey', 'deletionsClearedBefore', 'updatedAt'])
        && request.resource.data.keys().hasOnly(['role', 'status', 'transactionsDeletedAt', 'updatedAt'])
        && request.resource.data.status == 'deleted'
        && now('updatedAt');
    }

    // ---- shared categories ----
    match /categories/{id} {
      allow read: if isActive();
      allow create, update: if canManage()
        && request.resource.data.keys().hasOnly(['encryptedData', 'updatedAt'])
        && text(request.resource.data.encryptedData, 4000)
        && now('updatedAt');
      allow delete: if canManage();
    }

    // ---- shared transactions, each person under their own id ----
    match /entries/{uid}/transactions/{id} {
      // One's own also after leaving: deleting an account has to find them.
      allow read: if isMe(uid) || isActive();
      allow create, update: if isMe(uid)
        && isActive()
        && request.resource.data.keys().hasOnly(['encryptedData', 'deleted', 'updatedAt'])
        && (request.resource.data.deleted ? request.resource.data.encryptedData == '' : text(request.resource.data.encryptedData, 8000))
        && now('updatedAt');
      // Clearing out old deletion marks.
      allow delete: if isMe(uid)
        && resource.data.deleted == true
        && resource.data.updatedAt < request.time - duration.value(90, 'd');
      // Deleting one's account, after marking it as deleted.
      allow delete: if isMe(uid)
        && member(uid).status == 'deleted';
      // The owner: their own during a key reset, and those of people who are no longer members.
      allow delete: if isOwner()
        && (uid == request.auth.uid || member(uid).status != 'active');
    }

    // Everything else is refused, because nothing allows it.
  }
}
`;
