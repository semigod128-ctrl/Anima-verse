import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DEFAULT_AVATAR_IMAGE,
  DEFAULT_BANNER_IMAGE,
  type ActivityItem,
  type CommentItem,
  type CustomCollection,
  type FavouriteItem,
  type ListEntry,
  type ListStatus,
  type MediaSummary,
  type MediaType,
  type NotificationItem,
  type PublicUser,
  type ReviewItem,
} from '../types.ts';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase.ts';

// Blueprint-synced validation helpers
const USERNAME_REGEX = /^[a-zA-Z0-9_.-]+$/;

function sanitizeUsername(raw: string, fallbackUid: string): string {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_.-]/g, '')
    .slice(0, 24);
  if (cleaned.length >= 3 && USERNAME_REGEX.test(cleaned)) return cleaned;
  return `fan_${fallbackUid.slice(0, 8)}`;
}

function clampString(val: string | null | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

function isSafeClientImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/src/assets/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function makeDocId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  return `${prefix}_${rand}`;
}

export async function checkIsAdmin(fbUser: FirebaseUser): Promise<boolean> {
  if (fbUser.email === BOOTSTRAPPED_ADMIN_EMAIL && fbUser.emailVerified) {
    return true;
  }
  const path = `admins/${fbUser.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', fbUser.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function ensureUserProfile(fbUser: FirebaseUser): Promise<PublicUser> {
  const userPath = `users/${fbUser.uid}`;
  const privatePath = `users/${fbUser.uid}/private/info`;

  let profileSnap;
  try {
    profileSnap = await getDoc(doc(db, 'users', fbUser.uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  const isAdminUser = await checkIsAdmin(fbUser);

  if (!profileSnap.exists()) {
    const derivedName = sanitizeUsername(
      fbUser.displayName || fbUser.email?.split('@')[0] || 'animefan',
      fbUser.uid,
    );
    const avatarUrl =
      fbUser.photoURL && isSafeClientImageUrl(fbUser.photoURL)
        ? clampString(fbUser.photoURL, 500)
        : DEFAULT_AVATAR_IMAGE;

    try {
      await setDoc(doc(db, 'users', fbUser.uid), {
        uid: fbUser.uid,
        username: derivedName,
        usernameLower: derivedName.toLowerCase(),
        avatarUrl,
        bannerUrl: DEFAULT_BANNER_IMAGE,
        bio: '',
        status: 'active',
        trackedCount: 0,
        followersCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }

    try {
      await setDoc(doc(db, 'users', fbUser.uid, 'private', 'info'), {
        uid: fbUser.uid,
        email: clampString(fbUser.email || 'user@example.com', 120),
        emailVerified: Boolean(fbUser.emailVerified),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, privatePath);
    }

    return {
      id: fbUser.uid,
      username: derivedName,
      email: fbUser.email ?? undefined,
      role: isAdminUser ? 'admin' : 'user',
      status: 'active',
      emailVerified: Boolean(fbUser.emailVerified),
      avatarUrl,
      bannerUrl: DEFAULT_BANNER_IMAGE,
      bio: '',
      favourites: [],
      createdAt: new Date().toISOString(),
    };
  }

  const d = profileSnap.data();
  const favs = await getUserFavourites(fbUser.uid);

  return {
    id: fbUser.uid,
    username: String(d.username || 'Member'),
    email: fbUser.email ?? undefined,
    role: isAdminUser ? 'admin' : 'user',
    status: d.status === 'suspended' ? 'suspended' : 'active',
    emailVerified: Boolean(fbUser.emailVerified),
    avatarUrl: String(d.avatarUrl || DEFAULT_AVATAR_IMAGE),
    bannerUrl: String(d.bannerUrl || DEFAULT_BANNER_IMAGE),
    bio: String(d.bio || ''),
    favourites: favs,
    createdAt: toIsoString(d.createdAt),
  };
}

export async function updateUserProfile(
  uid: string,
  updates: { username: string; bio: string; avatarUrl: string; bannerUrl: string },
): Promise<void> {
  const cleanUsername = updates.username.trim();
  if (cleanUsername.length < 3 || cleanUsername.length > 24 || !USERNAME_REGEX.test(cleanUsername)) {
    throw new Error('Username must be 3–24 characters using letters, numbers, _, ., or -.');
  }
  if (!isSafeClientImageUrl(updates.avatarUrl) || !isSafeClientImageUrl(updates.bannerUrl)) {
    throw new Error('Image URLs must be valid https:// links.');
  }
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      username: cleanUsername,
      usernameLower: cleanUsername.toLowerCase(),
      bio: clampString(updates.bio, 400),
      avatarUrl: clampString(updates.avatarUrl, 500) || DEFAULT_AVATAR_IMAGE,
      bannerUrl: clampString(updates.bannerUrl, 500) || DEFAULT_BANNER_IMAGE,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteUserAccountData(uid: string): Promise<void> {
  try {
    const entriesSnap = await getDocs(
      query(collection(db, 'users', uid, 'listEntries'), where('userId', '==', uid), limit(200)),
    );
    for (const d of entriesSnap.docs) await deleteDoc(d.ref);

    const favsSnap = await getDocs(
      query(collection(db, 'users', uid, 'favourites'), where('userId', '==', uid), limit(200)),
    );
    for (const d of favsSnap.docs) await deleteDoc(d.ref);

    const colsSnap = await getDocs(query(collection(db, 'users', uid, 'collections'), limit(100)));
    for (const c of colsSnap.docs) {
      const itemsSnap = await getDocs(
        query(
          collection(db, 'users', uid, 'collections', c.id, 'items'),
          where('userId', '==', uid),
          where('collectionId', '==', c.id),
          limit(200),
        ),
      );
      for (const item of itemsSnap.docs) await deleteDoc(item.ref);
      await deleteDoc(c.ref);
    }

    await deleteDoc(doc(db, 'users', uid, 'private', 'info')).catch(() => null);
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
}

// =========================================================================
// PERSONAL LIST TRACKER
// =========================================================================

export async function getUserListEntries(uid: string): Promise<ListEntry[]> {
  const path = `users/${uid}/listEntries`;
  try {
    const q = query(collection(db, 'users', uid, 'listEntries'), where('userId', '==', uid), limit(250));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: String(data.userId),
        mediaId: Number(data.mediaId),
        mediaType: data.mediaType === 'MANGA' ? 'MANGA' : 'ANIME',
        title: String(data.title || 'Untitled'),
        coverImage: String(data.coverImage || ''),
        genres: Array.isArray(data.genres) ? data.genres : [],
        studios: Array.isArray(data.studios) ? data.studios : [],
        format: data.format ? String(data.format) : null,
        totalEpisodes: Number(data.totalEpisodes || 0) || null,
        duration: Number(data.duration || 0) || null,
        averageScore: Number(data.averageScore || 0) || null,
        releaseYear: Number(data.releaseYear || 0) || null,
        status: (data.status as ListStatus) || 'watching',
        progress: Number(data.progress || 0),
        score: Number(data.score || 0),
        notes: String(data.notes || ''),
        rewatchCount: Number(data.rewatchCount || 0),
        updatedAt: toIsoString(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertListEntry(
  uid: string,
  profile: PublicUser,
  payload: {
    mediaId: number;
    mediaType: MediaType;
    title: string;
    coverImage: string;
    genres: string[];
    studios: string[];
    format: string | null;
    totalEpisodes: number | null;
    duration: number | null;
    averageScore: number | null;
    releaseYear: number | null;
    status: ListStatus;
    progress: number;
    score: number;
    notes: string;
    rewatchCount: number;
    shareActivity?: boolean;
  },
): Promise<void> {
  const mediaDocId = String(payload.mediaId);
  const entryRef = doc(db, 'users', uid, 'listEntries', mediaDocId);
  const entryPath = `users/${uid}/listEntries/${mediaDocId}`;

  let existingSnap;
  try {
    existingSnap = await getDoc(entryRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, entryPath);
  }

  const totalEp = Math.max(0, Math.min(50000, Math.round(payload.totalEpisodes ?? 0)));
  let progress = Math.max(0, Math.min(50000, Math.round(payload.progress || 0)));
  if (payload.status === 'completed' && totalEp > 0 && progress < totalEp) {
    progress = totalEp;
  }

  const cleanGenres = (payload.genres ?? []).slice(0, 15).map((g) => clampString(g, 80)).filter(Boolean);
  const cleanStudios = (payload.studios ?? []).slice(0, 8).map((s) => clampString(s, 80)).filter(Boolean);

  const commonFields = {
    title: clampString(payload.title, 200) || 'Untitled',
    coverImage: clampString(payload.coverImage, 600),
    genres: cleanGenres,
    studios: cleanStudios,
    format: clampString(payload.format || 'TV', 30),
    totalEpisodes: totalEp,
    duration: Math.max(0, Math.min(1000, Math.round(payload.duration ?? 24))),
    averageScore: Math.max(0, Math.min(100, Number(payload.averageScore ?? 0))),
    releaseYear: Math.max(0, Math.min(2040, Math.round(payload.releaseYear ?? 0))),
    status: payload.status,
    progress,
    score: Math.max(0, Math.min(10, Number(payload.score || 0))),
    notes: clampString(payload.notes, 1000),
    rewatchCount: Math.max(0, Math.min(100, Math.round(payload.rewatchCount || 0))),
    updatedAt: serverTimestamp(),
  };

  try {
    if (existingSnap.exists()) {
      await updateDoc(entryRef, commonFields);
    } else {
      await setDoc(entryRef, {
        userId: uid,
        mediaId: Math.round(payload.mediaId),
        mediaType: payload.mediaType,
        ...commonFields,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', uid), {
        trackedCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => null);
    }
  } catch (err) {
    handleFirestoreError(err, existingSnap.exists() ? OperationType.UPDATE : OperationType.CREATE, entryPath);
  }

  if (payload.shareActivity) {
    const unit = payload.mediaType === 'MANGA' ? 'ch.' : 'ep.';
    const statusVerb: Record<ListStatus, string> = {
      watching: `is watching ${commonFields.title} (${unit} ${progress})`,
      completed: `completed ${commonFields.title}${commonFields.score > 0 ? ` — rated ${commonFields.score}/10` : ''}`,
      planning: `added ${commonFields.title} to Planning`,
      on_hold: `placed ${commonFields.title} on hold at ${unit} ${progress}`,
      dropped: `dropped ${commonFields.title} at ${unit} ${progress}`,
      rewatching: `is rewatching ${commonFields.title} (${unit} ${progress})`,
    };
    await createActivity(uid, profile, {
      kind: 'list_update',
      title: clampString(statusVerb[payload.status], 160),
      body: commonFields.notes || statusVerb[payload.status],
      hasSpoilers: false,
      mediaRef: {
        mediaId: payload.mediaId,
        mediaType: payload.mediaType,
        title: commonFields.title,
        coverImage: commonFields.coverImage,
      },
    }).catch(() => null);
  }
}

export async function deleteListEntry(uid: string, mediaId: number): Promise<void> {
  const path = `users/${uid}/listEntries/${mediaId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'listEntries', String(mediaId)));
    const cur = await getDoc(doc(db, 'users', uid));
    if (cur.exists() && Number(cur.data().trackedCount || 0) > 0) {
      await updateDoc(doc(db, 'users', uid), {
        trackedCount: increment(-1),
        updatedAt: serverTimestamp(),
      }).catch(() => null);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// =========================================================================
// FAVOURITES
// =========================================================================

export async function getUserFavourites(uid: string): Promise<FavouriteItem[]> {
  const path = `users/${uid}/favourites`;
  try {
    const q = query(collection(db, 'users', uid, 'favourites'), where('userId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        mediaId: Number(data.mediaId),
        mediaType: data.mediaType === 'MANGA' ? 'MANGA' : 'ANIME',
        title: String(data.title || ''),
        coverImage: String(data.coverImage || ''),
        releaseYear: Number(data.releaseYear || 0) || null,
        averageScore: Number(data.averageScore || 0) || null,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function toggleUserFavourite(
  uid: string,
  media: {
    mediaId: number;
    mediaType: MediaType;
    title: string;
    coverImage: string;
    releaseYear: number | null;
    averageScore: number | null;
  },
): Promise<boolean> {
  const ref = doc(db, 'users', uid, 'favourites', String(media.mediaId));
  const path = `users/${uid}/favourites/${media.mediaId}`;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      userId: uid,
      mediaId: Math.round(media.mediaId),
      mediaType: media.mediaType,
      title: clampString(media.title, 200) || 'Untitled',
      coverImage: clampString(media.coverImage, 600),
      releaseYear: Math.max(0, Math.min(2040, Math.round(media.releaseYear ?? 0))),
      averageScore: Math.max(0, Math.min(100, Number(media.averageScore ?? 0))),
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// =========================================================================
// CUSTOM COLLECTIONS
// =========================================================================

export async function getUserCollections(uid: string, onlyPublic = false): Promise<CustomCollection[]> {
  const path = `users/${uid}/collections`;
  try {
    const q = onlyPublic
      ? query(collection(db, 'users', uid, 'collections'), where('isPublic', '==', true), limit(50))
      : query(collection(db, 'users', uid, 'collections'), limit(50));
    const snap = await getDocs(q);
    const cols: CustomCollection[] = [];
    for (const cDoc of snap.docs) {
      const d = cDoc.data();
      const itemsSnap = await getDocs(
        query(
          collection(db, 'users', uid, 'collections', cDoc.id, 'items'),
          where('userId', '==', uid),
          where('collectionId', '==', cDoc.id),
          limit(50),
        ),
      );
      cols.push({
        id: cDoc.id,
        userId: String(d.userId),
        name: String(d.name),
        description: String(d.description || ''),
        isPublic: Boolean(d.isPublic),
        createdAt: toIsoString(d.createdAt),
        items: itemsSnap.docs.map((itemDoc) => {
          const idata = itemDoc.data();
          return {
            mediaId: Number(idata.mediaId),
            mediaType: idata.mediaType === 'MANGA' ? 'MANGA' : 'ANIME',
            title: String(idata.title || ''),
            coverImage: String(idata.coverImage || ''),
            addedAt: toIsoString(idata.createdAt),
          };
        }),
      });
    }
    return cols.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createCollection(
  uid: string,
  payload: { name: string; description: string; isPublic: boolean },
): Promise<void> {
  const colId = makeDocId('col');
  const path = `users/${uid}/collections/${colId}`;
  const cleanName = clampString(payload.name, 80);
  if (cleanName.length < 2) throw new Error('Collection name must be at least 2 characters.');
  try {
    await setDoc(doc(db, 'users', uid, 'collections', colId), {
      userId: uid,
      name: cleanName,
      description: clampString(payload.description, 300),
      isPublic: Boolean(payload.isPublic),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function addCollectionItem(
  uid: string,
  collectionId: string,
  item: { mediaId: number; mediaType: MediaType; title: string; coverImage: string },
): Promise<void> {
  const path = `users/${uid}/collections/${collectionId}/items/${item.mediaId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'collections', collectionId, 'items', String(item.mediaId)), {
      userId: uid,
      collectionId,
      mediaId: Math.round(item.mediaId),
      mediaType: item.mediaType,
      title: clampString(item.title, 200) || 'Untitled',
      coverImage: clampString(item.coverImage, 600),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function removeCollectionItem(
  uid: string,
  collectionId: string,
  mediaId: number,
): Promise<void> {
  const path = `users/${uid}/collections/${collectionId}/items/${mediaId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'collections', collectionId, 'items', String(mediaId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteCollection(uid: string, collectionId: string): Promise<void> {
  const path = `users/${uid}/collections/${collectionId}`;
  try {
    const itemsSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'collections', collectionId, 'items'),
        where('userId', '==', uid),
        where('collectionId', '==', collectionId),
        limit(100),
      ),
    );
    for (const item of itemsSnap.docs) await deleteDoc(item.ref);
    await deleteDoc(doc(db, 'users', uid, 'collections', collectionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// =========================================================================
// REVIEWS & LIKES
// =========================================================================

export async function getMediaReviews(mediaId: number, viewerUid?: string): Promise<ReviewItem[]> {
  const path = 'reviews';
  try {
    const q = query(
      collection(db, 'reviews'),
      where('status', '==', 'published'),
      where('mediaId', '==', mediaId),
      limit(50),
    );
    const snap = await getDocs(q);
    const items: ReviewItem[] = [];
    for (const rDoc of snap.docs) {
      const d = rDoc.data();
      let viewerLiked = false;
      if (viewerUid) {
        const likeSnap = await getDoc(doc(db, 'reviews', rDoc.id, 'likes', viewerUid)).catch(() => null);
        viewerLiked = Boolean(likeSnap?.exists());
      }
      const likesArr = viewerLiked && viewerUid ? [viewerUid] : [];
      // Represent total count cleanly by padding dummy markers only if needed, or expose real likesCount
      items.push({
        id: rDoc.id,
        userId: String(d.userId),
        mediaId: Number(d.mediaId),
        mediaType: d.mediaType === 'MANGA' ? 'MANGA' : 'ANIME',
        mediaTitle: String(d.mediaTitle || ''),
        mediaCover: String(d.mediaCover || ''),
        rating: Number(d.rating || 0),
        summary: String(d.summary || ''),
        body: String(d.body || ''),
        hasSpoilers: Boolean(d.hasSpoilers),
        likes: likesArr,
        likesCount: Number(d.likesCount || 0),
        viewerLiked,
        status: d.status === 'hidden' ? 'hidden' : 'published',
        createdAt: toIsoString(d.createdAt),
        updatedAt: toIsoString(d.updatedAt),
        author: {
          id: String(d.userId),
          username: String(d.authorUsername || 'Member'),
          role: 'user',
          status: 'active',
          emailVerified: true,
          avatarUrl: String(d.authorAvatar || DEFAULT_AVATAR_IMAGE),
          bannerUrl: DEFAULT_BANNER_IMAGE,
          bio: '',
          favourites: [],
          createdAt: toIsoString(d.createdAt),
        },
      } as ReviewItem & { likesCount: number; viewerLiked: boolean });
    }
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createReview(
  uid: string,
  profile: PublicUser,
  payload: {
    mediaId: number;
    mediaType: MediaType;
    mediaTitle: string;
    mediaCover: string;
    rating: number;
    summary: string;
    body: string;
    hasSpoilers: boolean;
  },
): Promise<void> {
  const summary = clampString(payload.summary, 140);
  const body = clampString(payload.body, 4000);
  if (summary.length < 4) throw new Error('Summary must be at least 4 characters.');
  if (body.length < 20) throw new Error('Review body must be at least 20 characters.');

  const reviewId = makeDocId('rev');
  const path = `reviews/${reviewId}`;
  try {
    await setDoc(doc(db, 'reviews', reviewId), {
      userId: uid,
      authorUsername: clampString(profile.username, 24) || 'Member',
      authorAvatar: clampString(profile.avatarUrl, 500),
      mediaId: Math.round(payload.mediaId),
      mediaType: payload.mediaType,
      mediaTitle: clampString(payload.mediaTitle, 200),
      mediaCover: clampString(payload.mediaCover, 600),
      rating: Math.max(1, Math.min(10, Number(payload.rating))),
      summary,
      body,
      hasSpoilers: Boolean(payload.hasSpoilers),
      likesCount: 0,
      status: 'published',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleReviewLike(
  reviewId: string,
  uid: string,
  actorUsername: string,
  targetUserId: string,
  mediaTitle: string,
  mediaId: number,
): Promise<{ liked: boolean; delta: number }> {
  const reviewRef = doc(db, 'reviews', reviewId);
  const likeRef = doc(db, 'reviews', reviewId, 'likes', uid);
  const path = `reviews/${reviewId}/likes/${uid}`;
  try {
    const [reviewSnap, likeSnap] = await Promise.all([getDoc(reviewRef), getDoc(likeRef)]);
    if (!reviewSnap.exists()) throw new Error('Review not found.');
    const curLikes = Number(reviewSnap.data().likesCount || 0);
    const batch = writeBatch(db);

    if (likeSnap.exists()) {
      batch.delete(likeRef);
      batch.update(reviewRef, {
        likesCount: Math.max(0, curLikes - 1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return { liked: false, delta: -1 };
    } else {
      batch.set(likeRef, {
        reviewId,
        userId: uid,
        createdAt: serverTimestamp(),
      });
      batch.update(reviewRef, {
        likesCount: curLikes + 1,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      if (targetUserId !== uid) {
        await sendNotification({
          userId: targetUserId,
          actorId: uid,
          type: 'review_like',
          message: `${actorUsername} liked your review of ${mediaTitle}.`,
          linkView: 'detail',
          linkId: String(mediaId),
        }).catch(() => null);
      }
      return { liked: true, delta: 1 };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteReview(reviewId: string): Promise<void> {
  const path = `reviews/${reviewId}`;
  try {
    await deleteDoc(doc(db, 'reviews', reviewId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// =========================================================================
// SOCIAL FEED, COMMENTS & LIKES
// =========================================================================

export async function getFeedActivities(
  scope: 'all' | 'following' | 'discussions' | 'recommendations',
  viewerUid?: string,
): Promise<ActivityItem[]> {
  const path = 'activities';
  try {
    let followingIds: Set<string> | null = null;
    if (scope === 'following' && viewerUid) {
      const followsSnap = await getDocs(
        query(collection(db, 'follows'), where('followerId', '==', viewerUid), limit(100)),
      );
      followingIds = new Set([viewerUid, ...followsSnap.docs.map((f) => String(f.data().followingId))]);
    }

    const q = query(collection(db, 'activities'), where('status', '==', 'visible'), limit(60));
    const snap = await getDocs(q);

    const rows: ActivityItem[] = [];
    for (const aDoc of snap.docs) {
      const d = aDoc.data();
      if (scope === 'discussions' && d.kind !== 'discussion') continue;
      if (scope === 'recommendations' && d.kind !== 'recommendation') continue;
      if (scope === 'following' && followingIds && !followingIds.has(String(d.userId))) continue;

      const [commentsSnap, likeSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'activities', aDoc.id, 'comments'),
            where('activityId', '==', aDoc.id),
            limit(30),
          ),
        ),
        viewerUid
          ? getDoc(doc(db, 'activities', aDoc.id, 'likes', viewerUid)).catch(() => null)
          : Promise.resolve(null),
      ]);

      const comments: CommentItem[] = commentsSnap.docs
        .map((cDoc) => {
          const cd = cDoc.data();
          return {
            id: cDoc.id,
            activityId: aDoc.id,
            userId: String(cd.userId),
            body: String(cd.body || ''),
            hasSpoilers: Boolean(cd.hasSpoilers),
            createdAt: toIsoString(cd.createdAt),
            author: {
              id: String(cd.userId),
              username: String(cd.authorUsername || 'Member'),
              role: 'user' as const,
              status: 'active' as const,
              emailVerified: true,
              avatarUrl: String(cd.authorAvatar || DEFAULT_AVATAR_IMAGE),
              bannerUrl: DEFAULT_BANNER_IMAGE,
              bio: '',
              favourites: [],
              createdAt: toIsoString(cd.createdAt),
            },
          };
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      const viewerLiked = Boolean(likeSnap?.exists());
      const likesCount = Number(d.likesCount || 0);

      rows.push({
        id: aDoc.id,
        userId: String(d.userId),
        kind: d.kind,
        title: String(d.title || ''),
        body: String(d.body || ''),
        mediaRef:
          Number(d.mediaId || 0) > 0
            ? {
                mediaId: Number(d.mediaId),
                mediaType: d.mediaType === 'MANGA' ? 'MANGA' : 'ANIME',
                title: String(d.mediaTitle || ''),
                coverImage: String(d.mediaCover || ''),
              }
            : undefined,
        hasSpoilers: Boolean(d.hasSpoilers),
        likes: viewerLiked && viewerUid ? [viewerUid] : [],
        likesCount,
        viewerLiked,
        status: d.status === 'hidden' ? 'hidden' : 'visible',
        createdAt: toIsoString(d.createdAt),
        author: {
          id: String(d.userId),
          username: String(d.authorUsername || 'Member'),
          role: 'user',
          status: 'active',
          emailVerified: true,
          avatarUrl: String(d.authorAvatar || DEFAULT_AVATAR_IMAGE),
          bannerUrl: DEFAULT_BANNER_IMAGE,
          bio: '',
          favourites: [],
          createdAt: toIsoString(d.createdAt),
        },
        comments,
      } as ActivityItem & { likesCount: number; viewerLiked: boolean });
    }

    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createActivity(
  uid: string,
  profile: PublicUser,
  payload: {
    kind: 'post' | 'discussion' | 'recommendation' | 'list_update';
    title: string;
    body: string;
    hasSpoilers: boolean;
    mediaRef?: { mediaId: number; mediaType: MediaType; title: string; coverImage: string };
  },
): Promise<void> {
  const cleanBody = clampString(payload.body, 2500);
  if (!cleanBody) throw new Error('Post message cannot be empty.');
  const cleanTitle = clampString(payload.title, 160);
  if (payload.kind === 'discussion' && cleanTitle.length < 3) {
    throw new Error('Discussions require a topic title.');
  }

  const activityId = makeDocId('act');
  const path = `activities/${activityId}`;
  try {
    await setDoc(doc(db, 'activities', activityId), {
      userId: uid,
      authorUsername: clampString(profile.username, 24) || 'Member',
      authorAvatar: clampString(profile.avatarUrl, 500),
      kind: payload.kind,
      title: cleanTitle,
      body: cleanBody,
      mediaId: payload.mediaRef ? Math.round(payload.mediaRef.mediaId) : 0,
      mediaType: payload.mediaRef ? payload.mediaRef.mediaType : '',
      mediaTitle: payload.mediaRef ? clampString(payload.mediaRef.title, 200) : '',
      mediaCover: payload.mediaRef ? clampString(payload.mediaRef.coverImage, 600) : '',
      hasSpoilers: Boolean(payload.hasSpoilers),
      likesCount: 0,
      commentsCount: 0,
      status: 'visible',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleActivityLike(
  activityId: string,
  uid: string,
  actorUsername: string,
  targetUserId: string,
): Promise<{ liked: boolean; delta: number }> {
  const actRef = doc(db, 'activities', activityId);
  const likeRef = doc(db, 'activities', activityId, 'likes', uid);
  const path = `activities/${activityId}/likes/${uid}`;
  try {
    const [actSnap, likeSnap] = await Promise.all([getDoc(actRef), getDoc(likeRef)]);
    if (!actSnap.exists()) throw new Error('Post not found.');
    const curLikes = Number(actSnap.data().likesCount || 0);
    const batch = writeBatch(db);

    if (likeSnap.exists()) {
      batch.delete(likeRef);
      batch.update(actRef, {
        likesCount: Math.max(0, curLikes - 1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return { liked: false, delta: -1 };
    } else {
      batch.set(likeRef, {
        activityId,
        userId: uid,
        createdAt: serverTimestamp(),
      });
      batch.update(actRef, {
        likesCount: curLikes + 1,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      if (targetUserId !== uid) {
        await sendNotification({
          userId: targetUserId,
          actorId: uid,
          type: 'like',
          message: `${actorUsername} liked your post.`,
          linkView: 'social',
          linkId: activityId,
        }).catch(() => null);
      }
      return { liked: true, delta: 1 };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function addActivityComment(
  activityId: string,
  uid: string,
  profile: PublicUser,
  body: string,
  hasSpoilers: boolean,
  targetUserId: string,
): Promise<CommentItem> {
  const cleanBody = clampString(body, 1200);
  if (!cleanBody) throw new Error('Comment cannot be empty.');
  const commentId = makeDocId('cmt');
  const path = `activities/${activityId}/comments/${commentId}`;
  try {
    const actRef = doc(db, 'activities', activityId);
    const actSnap = await getDoc(actRef);
    if (!actSnap.exists()) throw new Error('Post not found.');
    const curComments = Number(actSnap.data().commentsCount || 0);

    const batch = writeBatch(db);
    batch.set(doc(db, 'activities', activityId, 'comments', commentId), {
      activityId,
      userId: uid,
      authorUsername: clampString(profile.username, 24) || 'Member',
      authorAvatar: clampString(profile.avatarUrl, 500),
      body: cleanBody,
      hasSpoilers: Boolean(hasSpoilers),
      createdAt: serverTimestamp(),
    });
    batch.update(actRef, {
      commentsCount: curComments + 1,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    if (targetUserId !== uid) {
      await sendNotification({
        userId: targetUserId,
        actorId: uid,
        type: 'comment',
        message: `${profile.username} replied to your post.`,
        linkView: 'social',
        linkId: activityId,
      }).catch(() => null);
    }

    return {
      id: commentId,
      activityId,
      userId: uid,
      body: cleanBody,
      hasSpoilers,
      createdAt: new Date().toISOString(),
      author: profile,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteActivity(activityId: string): Promise<void> {
  const path = `activities/${activityId}`;
  try {
    await deleteDoc(doc(db, 'activities', activityId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// =========================================================================
// COMMUNITY MEMBERS, PROFILES & FOLLOWS
// =========================================================================

export async function getCommunityUsers(
  searchQuery: string,
  viewerUid?: string,
): Promise<Array<PublicUser & { trackedCount: number; followersCount: number; isFollowing: boolean }>> {
  const path = 'users';
  try {
    const [usersSnap, followsSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), where('status', '==', 'active'), limit(40))),
      viewerUid
        ? getDocs(query(collection(db, 'follows'), where('followerId', '==', viewerUid), limit(100)))
        : Promise.resolve(null),
    ]);

    const followingSet = new Set(
      followsSnap ? followsSnap.docs.map((f) => String(f.data().followingId)) : [],
    );
    const q = searchQuery.trim().toLowerCase();

    return usersSnap.docs
      .map((uDoc) => {
        const d = uDoc.data();
        return {
          id: uDoc.id,
          username: String(d.username || 'Member'),
          role: 'user' as const,
          status: 'active' as const,
          emailVerified: true,
          avatarUrl: String(d.avatarUrl || DEFAULT_AVATAR_IMAGE),
          bannerUrl: String(d.bannerUrl || DEFAULT_BANNER_IMAGE),
          bio: String(d.bio || ''),
          favourites: [],
          createdAt: toIsoString(d.createdAt),
          trackedCount: Number(d.trackedCount || 0),
          followersCount: Number(d.followersCount || 0),
          isFollowing: followingSet.has(uDoc.id),
        };
      })
      .filter((u) => !q || u.username.toLowerCase().includes(q) || u.bio.toLowerCase().includes(q));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getPublicProfileByUsername(username: string, viewerUid?: string) {
  const path = 'users';
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users'),
        where('status', '==', 'active'),
        where('usernameLower', '==', username.trim().toLowerCase()),
        limit(1),
      ),
    );
    if (snap.empty) {
      throw new Error('User profile not found.');
    }
    const targetDoc = snap.docs[0];
    const d = targetDoc.data();
    const targetUid = targetDoc.id;

    const [entries, favourites, collections, followersSnap, followingSnap] = await Promise.all([
      getUserListEntries(targetUid),
      getUserFavourites(targetUid),
      getUserCollections(targetUid, viewerUid !== targetUid),
      getDocs(query(collection(db, 'follows'), where('followingId', '==', targetUid), limit(100))),
      getDocs(query(collection(db, 'follows'), where('followerId', '==', targetUid), limit(100))),
    ]);

    const followers: PublicUser[] = followersSnap.docs.map((f) => {
      const fd = f.data();
      return {
        id: String(fd.followerId),
        username: String(fd.followerUsername || 'Member'),
        role: 'user',
        status: 'active',
        emailVerified: true,
        avatarUrl: DEFAULT_AVATAR_IMAGE,
        bannerUrl: DEFAULT_BANNER_IMAGE,
        bio: '',
        favourites: [],
        createdAt: toIsoString(fd.createdAt),
      };
    });

    const following: PublicUser[] = followingSnap.docs.map((f) => {
      const fd = f.data();
      return {
        id: String(fd.followingId),
        username: String(fd.followingUsername || 'Member'),
        role: 'user',
        status: 'active',
        emailVerified: true,
        avatarUrl: DEFAULT_AVATAR_IMAGE,
        bannerUrl: DEFAULT_BANNER_IMAGE,
        bio: '',
        favourites: [],
        createdAt: toIsoString(fd.createdAt),
      };
    });

    const profile: PublicUser = {
      id: targetUid,
      username: String(d.username || 'Member'),
      role: 'user',
      status: 'active',
      emailVerified: true,
      avatarUrl: String(d.avatarUrl || DEFAULT_AVATAR_IMAGE),
      bannerUrl: String(d.bannerUrl || DEFAULT_BANNER_IMAGE),
      bio: String(d.bio || ''),
      favourites,
      createdAt: toIsoString(d.createdAt),
    };

    const isFollowing = viewerUid ? followers.some((f) => f.id === viewerUid) : false;

    return {
      profile,
      entries,
      collections,
      followers,
      following,
      isFollowing,
    };
  } catch (err) {
    if (err instanceof Error && err.message === 'User profile not found.') throw err;
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function toggleFollowUser(
  viewer: PublicUser,
  target: { id: string; username: string },
): Promise<boolean> {
  if (viewer.id === target.id) throw new Error('You cannot follow yourself.');
  const followId = `${viewer.id}_${target.id}`;
  const ref = doc(db, 'follows', followId);
  const path = `follows/${followId}`;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
      return false;
    }
    await setDoc(ref, {
      followerId: viewer.id,
      followingId: target.id,
      followerUsername: clampString(viewer.username, 24),
      followingUsername: clampString(target.username, 24),
      createdAt: serverTimestamp(),
    });
    await sendNotification({
      userId: target.id,
      actorId: viewer.id,
      type: 'follow',
      message: `${viewer.username} started following you.`,
      linkView: 'profile',
      linkId: viewer.username,
    }).catch(() => null);
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// =========================================================================
// NOTIFICATIONS & REPORTS
// =========================================================================

export async function sendNotification(payload: {
  userId: string;
  actorId: string;
  type: 'follow' | 'like' | 'comment' | 'review_like' | 'system';
  message: string;
  linkView?: string;
  linkId?: string;
}): Promise<void> {
  const notifId = makeDocId('ntf');
  const path = `notifications/${notifId}`;
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      userId: payload.userId,
      actorId: payload.actorId,
      type: payload.type,
      message: clampString(payload.message, 300),
      linkView: clampString(payload.linkView || '', 40),
      linkId: clampString(payload.linkId || '', 128),
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function getUserNotifications(uid: string): Promise<NotificationItem[]> {
  const path = 'notifications';
  try {
    const snap = await getDocs(
      query(collection(db, 'notifications'), where('userId', '==', uid), limit(40)),
    );
    return snap.docs
      .map((n) => {
        const d = n.data();
        return {
          id: n.id,
          userId: String(d.userId),
          actorId: d.actorId ? String(d.actorId) : null,
          type: d.type,
          message: String(d.message || ''),
          linkView: d.linkView ? String(d.linkView) : undefined,
          linkId: d.linkId ? String(d.linkId) : undefined,
          read: Boolean(d.read),
          createdAt: toIsoString(d.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function markAllNotificationsRead(uid: string): Promise<void> {
  const path = 'notifications';
  try {
    const snap = await getDocs(
      query(
        collection(db, 'notifications'),
        where('userId', '==', uid),
        where('read', '==', false),
        limit(40),
      ),
    );
    if (snap.empty) return;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.update(d.ref, { read: true, updatedAt: serverTimestamp() });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createReport(
  uid: string,
  username: string,
  payload: {
    targetType: 'review' | 'activity' | 'comment' | 'user';
    targetId: string;
    reason: string;
  },
): Promise<void> {
  const reason = clampString(payload.reason, 500);
  if (reason.length < 5) throw new Error('Please provide at least 5 characters for the report reason.');
  const reportId = makeDocId('rep');
  const path = `reports/${reportId}`;
  try {
    await setDoc(doc(db, 'reports', reportId), {
      reporterId: uid,
      reporterUsername: clampString(username, 24) || 'Member',
      targetType: payload.targetType,
      targetId: clampString(payload.targetId, 128),
      reason,
      status: 'open',
      resolutionNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// =========================================================================
// CUSTOM CATALOG & ADMIN OPERATIONS
// =========================================================================

export async function getCustomCatalogItems(): Promise<MediaSummary[]> {
  const path = 'customCatalog';
  try {
    const snap = await getDocs(
      query(collection(db, 'customCatalog'), where('mediaId', '>=', 90000000), limit(50)),
    );
    return snap.docs.map((cDoc) => {
      const d = cDoc.data();
      return {
        id: Number(d.mediaId),
        type: d.type === 'MANGA' ? 'MANGA' : 'ANIME',
        title: String(d.title || ''),
        englishTitle: String(d.title || ''),
        romajiTitle: String(d.title || ''),
        nativeTitle: null,
        coverImage: String(d.coverImage || ''),
        coverColor: '#E11D48',
        bannerImage: null,
        averageScore: Number(d.averageScore || 80),
        popularity: 1,
        favourites: 0,
        releaseYear: Number(d.releaseYear || 2026),
        season: null,
        episodes: d.type === 'ANIME' ? Number(d.episodes || 12) : null,
        chapters: d.type === 'MANGA' ? Number(d.chapters || 24) : null,
        volumes: null,
        duration: 24,
        format: String(d.format || 'TV'),
        status: String(d.status || 'RELEASING'),
        genres: Array.isArray(d.genres) ? d.genres : [],
        studios: Array.isArray(d.studios) ? d.studios : [],
        description: String(d.description || ''),
        isCustom: true,
      };
    });
  } catch {
    return [];
  }
}

export async function getCustomCatalogItemById(mediaId: number): Promise<MediaSummary | null> {
  try {
    const snap = await getDoc(doc(db, 'customCatalog', String(mediaId)));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: Number(d.mediaId),
      type: d.type === 'MANGA' ? 'MANGA' : 'ANIME',
      title: String(d.title || ''),
      englishTitle: String(d.title || ''),
      romajiTitle: String(d.title || ''),
      nativeTitle: null,
      coverImage: String(d.coverImage || ''),
      coverColor: '#E11D48',
      bannerImage: null,
      averageScore: Number(d.averageScore || 80),
      popularity: 1,
      favourites: 0,
      releaseYear: Number(d.releaseYear || 2026),
      season: null,
      episodes: d.type === 'ANIME' ? Number(d.episodes || 12) : null,
      chapters: d.type === 'MANGA' ? Number(d.chapters || 24) : null,
      volumes: null,
      duration: 24,
      format: String(d.format || 'TV'),
      status: String(d.status || 'RELEASING'),
      genres: Array.isArray(d.genres) ? d.genres : [],
      studios: Array.isArray(d.studios) ? d.studios : [],
      description: String(d.description || ''),
      isCustom: true,
    };
  } catch {
    return null;
  }
}

export async function getAdminDashboardSnapshot() {
  try {
    const [usersSnap, adminsSnap, reviewsSnap, activitiesSnap, reportsSnap, catalogItems] =
      await Promise.all([
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'admins'), limit(100))),
        getDocs(query(collection(db, 'reviews'), limit(100))),
        getDocs(query(collection(db, 'activities'), limit(100))),
        getDocs(query(collection(db, 'reports'), limit(100))),
        getCustomCatalogItems(),
      ]);

    const adminIds = new Set(adminsSnap.docs.map((d) => d.id));

    const users = usersSnap.docs.map((uDoc) => {
      const d = uDoc.data();
      return {
        id: uDoc.id,
        username: String(d.username || 'Member'),
        role: adminIds.has(uDoc.id) ? ('admin' as const) : ('user' as const),
        status: d.status === 'suspended' ? ('suspended' as const) : ('active' as const),
        emailVerified: true,
        avatarUrl: String(d.avatarUrl || DEFAULT_AVATAR_IMAGE),
        bannerUrl: String(d.bannerUrl || DEFAULT_BANNER_IMAGE),
        bio: String(d.bio || ''),
        favourites: [],
        createdAt: toIsoString(d.createdAt),
        listCount: Number(d.trackedCount || 0),
        reviewCount: reviewsSnap.docs.filter((r) => r.data().userId === uDoc.id).length,
      };
    });

    const reviews = reviewsSnap.docs.map((r) => {
      const d = r.data();
      return {
        id: r.id,
        mediaTitle: String(d.mediaTitle || ''),
        authorUsername: String(d.authorUsername || 'Member'),
        rating: Number(d.rating || 0),
        summary: String(d.summary || ''),
        status: d.status === 'hidden' ? ('hidden' as const) : ('published' as const),
        createdAt: toIsoString(d.createdAt),
      };
    });

    const activities = activitiesSnap.docs.map((a) => {
      const d = a.data();
      return {
        id: a.id,
        authorUsername: String(d.authorUsername || 'Member'),
        kind: String(d.kind || 'post'),
        title: String(d.title || ''),
        body: String(d.body || ''),
        status: d.status === 'hidden' ? ('hidden' as const) : ('visible' as const),
        createdAt: toIsoString(d.createdAt),
      };
    });

    const reports = reportsSnap.docs.map((rep) => {
      const d = rep.data();
      return {
        id: rep.id,
        reporterUsername: String(d.reporterUsername || 'Member'),
        targetType: String(d.targetType || ''),
        targetId: String(d.targetId || ''),
        reason: String(d.reason || ''),
        status: (d.status as 'open' | 'resolved' | 'dismissed') || 'open',
        resolutionNote: String(d.resolutionNote || ''),
        createdAt: toIsoString(d.createdAt),
      };
    });

    const totalTrackedSum = users.reduce((acc, u) => acc + u.listCount, 0);

    return {
      overview: {
        metrics: {
          totalUsers: users.length,
          activeUsers: users.filter((u) => u.status === 'active').length,
          verifiedUsers: users.length,
          totalListEntries: totalTrackedSum,
          totalReviews: reviews.length,
          totalActivities: activities.length,
          totalComments: 0,
          openReports: reports.filter((r) => r.status === 'open').length,
          customCatalogCount: catalogItems.length,
        },
        tableCounts: [
          { table: 'users', rows: users.length },
          { table: 'admins', rows: adminsSnap.size },
          { table: 'reviews', rows: reviews.length },
          { table: 'activities', rows: activities.length },
          { table: 'reports', rows: reports.length },
          { table: 'customCatalog', rows: catalogItems.length },
        ],
      },
      users,
      catalog: catalogItems,
      moderation: { reviews, activities, reports },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admin_dashboard');
  }
}

export async function adminToggleUserRole(
  targetUid: string,
  makeAdmin: boolean,
  granterUid: string,
): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    if (makeAdmin) {
      await setDoc(doc(db, 'admins', targetUid), {
        uid: targetUid,
        grantedBy: granterUid,
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(doc(db, 'admins', targetUid));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function adminSetUserStatus(
  targetUid: string,
  status: 'active' | 'suspended',
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminSetReviewStatus(
  reviewId: string,
  status: 'published' | 'hidden',
): Promise<void> {
  const path = `reviews/${reviewId}`;
  try {
    await updateDoc(doc(db, 'reviews', reviewId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminSetActivityStatus(
  activityId: string,
  status: 'visible' | 'hidden',
): Promise<void> {
  const path = `activities/${activityId}`;
  try {
    await updateDoc(doc(db, 'activities', activityId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminResolveReport(
  reportId: string,
  status: 'resolved' | 'dismissed',
  resolutionNote: string,
): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status,
      resolutionNote: clampString(resolutionNote, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminCreateCustomCatalog(
  adminUid: string,
  payload: {
    title: string;
    type: MediaType;
    releaseYear: number;
    episodes: number;
    chapters: number;
    genres: string[];
    studios: string[];
    coverImage: string;
    description: string;
  },
): Promise<void> {
  if (!isSafeClientImageUrl(payload.coverImage)) {
    throw new Error('Cover image must be a valid https:// URL.');
  }
  const mediaId = 90000000 + Math.floor(Date.now() % 9000000);
  const path = `customCatalog/${mediaId}`;
  try {
    await setDoc(doc(db, 'customCatalog', String(mediaId)), {
      mediaId,
      type: payload.type,
      title: clampString(payload.title, 160),
      format: payload.type === 'ANIME' ? 'TV' : 'MANGA',
      status: 'RELEASING',
      releaseYear: Math.max(1950, Math.min(2040, Math.round(payload.releaseYear || 2026))),
      episodes: payload.type === 'ANIME' ? Math.max(0, Math.min(5000, Math.round(payload.episodes || 12))) : 0,
      chapters: payload.type === 'MANGA' ? Math.max(0, Math.min(5000, Math.round(payload.chapters || 24))) : 0,
      averageScore: 82,
      genres: payload.genres.slice(0, 10).map((g) => clampString(g, 80)).filter(Boolean),
      studios: payload.studios.slice(0, 5).map((s) => clampString(s, 80)).filter(Boolean),
      coverImage: clampString(payload.coverImage, 600),
      description: clampString(payload.description, 1500),
      createdByUserId: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function adminDeleteCustomCatalog(mediaId: number): Promise<void> {
  const path = `customCatalog/${mediaId}`;
  try {
    await deleteDoc(doc(db, 'customCatalog', String(mediaId)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
