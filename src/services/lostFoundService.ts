import { supabase } from '../lib/supabase';
import type {
  LostFoundCategory,
  LostFoundListing,
  LostFoundMediaItem,
  LostFoundStatus,
  LostFoundType,
  UserProfile,
} from '../types/campusly';
import { isMissingSchemaError } from './arenaService';
import {
  cleanupDiscardedMediaUrl,
  cleanupMediaPathsAfterDbChange,
  createNotification,
  ensureConversation,
  extractStoragePathFromUrl,
  sendDirectMessage,
  uploadMediaFile,
} from './campuslyService';

export interface LostFoundCategoryMeta {
  id: LostFoundCategory;
  label: string;
  shortLabel: string;
  sensitiveByDefault: boolean;
}

export const LOST_FOUND_CATEGORIES: LostFoundCategoryMeta[] = [
  { id: 'electronics', label: 'Electronics', shortLabel: 'Electronics', sensitiveByDefault: true },
  { id: 'wallets_money', label: 'Wallets & Money', shortLabel: 'Wallets', sensitiveByDefault: true },
  { id: 'id_cards_documents', label: 'ID Cards & Documents', shortLabel: 'ID Cards', sensitiveByDefault: true },
  { id: 'books_stationery', label: 'Books & Stationery', shortLabel: 'Books', sensitiveByDefault: false },
  { id: 'clothing_accessories', label: 'Clothing & Accessories', shortLabel: 'Clothing', sensitiveByDefault: false },
  { id: 'keys', label: 'Keys', shortLabel: 'Keys', sensitiveByDefault: false },
  { id: 'bags', label: 'Bags', shortLabel: 'Bags', sensitiveByDefault: false },
  { id: 'jewellery', label: 'Jewellery', shortLabel: 'Jewellery', sensitiveByDefault: false },
  { id: 'other', label: 'Other', shortLabel: 'Other', sensitiveByDefault: false },
];

export const SENSITIVE_LOST_FOUND_CATEGORIES = new Set<LostFoundCategory>([
  'electronics',
  'wallets_money',
  'id_cards_documents',
]);

export function getCategoryLabel(cat: LostFoundCategory): string {
  return LOST_FOUND_CATEGORIES.find((c) => c.id === cat)?.label || 'Other';
}

function makeLfId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapLostFoundMedia(row: any): LostFoundMediaItem {
  return {
    id: row.id,
    listingId: row.listing_id,
    userId: row.user_id,
    imageUrl: row.image_url,
    storagePath: row.storage_path || '',
    sortOrder: Number(row.sort_order || 0),
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapLostFoundListing(row: any, mediaRows: LostFoundMediaItem[] = []): LostFoundListing {
  return {
    id: row.id,
    userId: row.user_id,
    listingType: (row.listing_type === 'found' ? 'found' : 'lost') as LostFoundType,
    itemName: row.item_name || '',
    category: (row.category || 'other') as LostFoundCategory,
    collegeName: row.college_name || '',
    collegeVerified: Boolean(row.college_verified),
    location: row.location || '',
    eventDate: row.event_date || '',
    description: row.description || '',
    additionalDetails: row.additional_details || '',
    status: (row.status || 'active') as LostFoundStatus,
    ownerDisplayName: row.owner_display_name || 'Campus Student',
    ownerUsername: row.owner_username || 'student',
    ownerAvatarUrl: row.owner_avatar_url || '',
    media: mediaRows.sort((a, b) => a.sortOrder - b.sortOrder),
    resolvedAt: row.resolved_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export interface FetchLostFoundResult {
  listings: LostFoundListing[];
  migrationRequired: boolean;
}

export async function fetchLostFoundListings(): Promise<FetchLostFoundResult> {
  const { data, error } = await supabase
    .from('lost_found_listings')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(150);

  if (error) {
    if (isMissingSchemaError(error)) {
      return { listings: [], migrationRequired: true };
    }
    throw new Error(error.message || 'Unable to load Lost & Found listings.');
  }

  const rows = data || [];
  if (rows.length === 0) {
    return { listings: [], migrationRequired: false };
  }

  const listingIds = rows.map((r) => r.id);
  const { data: mediaData } = await supabase
    .from('lost_found_media')
    .select('*')
    .in('listing_id', listingIds)
    .order('sort_order', { ascending: true });

  const mediaByListing = new Map<string, LostFoundMediaItem[]>();
  for (const mRow of mediaData || []) {
    const mapped = mapLostFoundMedia(mRow);
    const list = mediaByListing.get(mapped.listingId) || [];
    list.push(mapped);
    mediaByListing.set(mapped.listingId, list);
  }

  return {
    listings: rows.map((r) => mapLostFoundListing(r, mediaByListing.get(r.id) || [])),
    migrationRequired: false,
  };
}

export async function fetchLostFoundById(listingId: string): Promise<LostFoundListing | null> {
  if (!listingId) return null;
  const { data, error } = await supabase
    .from('lost_found_listings')
    .select('*')
    .eq('id', listingId)
    .maybeSingle();

  if (error || !data) return null;

  const { data: mediaData } = await supabase
    .from('lost_found_media')
    .select('*')
    .eq('listing_id', listingId)
    .order('sort_order', { ascending: true });

  return mapLostFoundListing(data, (mediaData || []).map(mapLostFoundMedia));
}

export async function uploadLostFoundImage(uid: string, file: File): Promise<{
  imageUrl: string;
  storagePath: string;
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Only image files (JPG, PNG, WebP) can be uploaded.');
  }
  const imageUrl = await uploadMediaFile(uid, 'lost_found', file);
  const storagePath = extractStoragePathFromUrl(imageUrl) || '';
  return { imageUrl, storagePath };
}

export async function discardUnpostedLostFoundImage(imageUrl: string): Promise<void> {
  await cleanupDiscardedMediaUrl(imageUrl);
}

export async function createLostFoundListing(input: {
  owner: UserProfile;
  listingType: LostFoundType;
  itemName: string;
  category: LostFoundCategory;
  collegeName: string;
  location: string;
  eventDate: string;
  description: string;
  additionalDetails: string;
  uploadedImages: Array<{ imageUrl: string; storagePath: string }>;
}): Promise<LostFoundListing> {
  const listingId = makeLfId('lf');
  const { data: inserted, error } = await supabase
    .from('lost_found_listings')
    .insert({
      id: listingId,
      user_id: input.owner.uid,
      listing_type: input.listingType,
      item_name: input.itemName.trim().slice(0, 120),
      category: input.category,
      college_name: input.collegeName.trim().slice(0, 120),
      location: input.location.trim().slice(0, 160),
      event_date: input.eventDate || new Date().toISOString().slice(0, 10),
      description: input.description.trim().slice(0, 2000),
      additional_details: input.additionalDetails.trim().slice(0, 600),
      status: 'active',
      owner_display_name: input.owner.displayName,
      owner_username: input.owner.username,
      owner_avatar_url: input.owner.avatarUrl || '',
    })
    .select('*')
    .single();

  if (error || !inserted) {
    throw new Error(error?.message || 'Unable to publish Lost & Found listing.');
  }

  let mediaItems: LostFoundMediaItem[] = [];
  if (input.uploadedImages.length > 0) {
    const mediaRows = input.uploadedImages.slice(0, 5).map((img, idx) => ({
      id: makeLfId('lfm'),
      listing_id: listingId,
      user_id: input.owner.uid,
      image_url: img.imageUrl.slice(0, 1024),
      storage_path: (img.storagePath || extractStoragePathFromUrl(img.imageUrl) || '').slice(0, 512),
      sort_order: idx,
    }));

    const { data: insertedMedia, error: mediaErr } = await supabase
      .from('lost_found_media')
      .insert(mediaRows)
      .select('*');

    if (mediaErr) {
      // Clean up partially inserted listing so DB stays consistent
      await supabase.rpc('delete_lost_found_listing_permanently', { p_listing_id: listingId });
      throw new Error(mediaErr.message || 'Unable to attach images to listing.');
    }
    mediaItems = (insertedMedia || []).map(mapLostFoundMedia);
  }

  return mapLostFoundListing(inserted, mediaItems);
}

export async function updateLostFoundListing(input: {
  owner: UserProfile;
  listingId: string;
  listingType: LostFoundType;
  itemName: string;
  category: LostFoundCategory;
  collegeName: string;
  location: string;
  eventDate: string;
  description: string;
  additionalDetails: string;
  keptMediaIds: string[];
  removedMediaUrls: string[];
  newlyUploadedImages: Array<{ imageUrl: string; storagePath: string }>;
}): Promise<LostFoundListing> {
  const { data: updated, error } = await supabase
    .from('lost_found_listings')
    .update({
      listing_type: input.listingType,
      item_name: input.itemName.trim().slice(0, 120),
      category: input.category,
      college_name: input.collegeName.trim().slice(0, 120),
      location: input.location.trim().slice(0, 160),
      event_date: input.eventDate || new Date().toISOString().slice(0, 10),
      description: input.description.trim().slice(0, 2000),
      additional_details: input.additionalDetails.trim().slice(0, 600),
    })
    .eq('id', input.listingId)
    .eq('user_id', input.owner.uid)
    .select('*')
    .single();

  if (error || !updated) {
    throw new Error(error?.message || 'Unable to update listing.');
  }

  // Delete removed media rows (after_delete trigger enqueues Storage deletion)
  const { data: existingMedia } = await supabase
    .from('lost_found_media')
    .select('*')
    .eq('listing_id', input.listingId);

  const keptSet = new Set(input.keptMediaIds);
  const toDelete = (existingMedia || []).filter((m) => !keptSet.has(m.id));
  if (toDelete.length > 0) {
    const deleteIds = toDelete.map((m) => m.id);
    await supabase.from('lost_found_media').delete().in('id', deleteIds);
    const urlsToClean = [
      ...toDelete.map((m) => String(m.image_url || '')),
      ...input.removedMediaUrls,
    ];
    await cleanupMediaPathsAfterDbChange(urlsToClean);
  }

  const baseOrder = input.keptMediaIds.length;
  if (input.newlyUploadedImages.length > 0) {
    const inserts = input.newlyUploadedImages.slice(0, 5 - baseOrder).map((img, idx) => ({
      id: makeLfId('lfm'),
      listing_id: input.listingId,
      user_id: input.owner.uid,
      image_url: img.imageUrl.slice(0, 1024),
      storage_path: (img.storagePath || extractStoragePathFromUrl(img.imageUrl) || '').slice(0, 512),
      sort_order: baseOrder + idx,
    }));
    await supabase.from('lost_found_media').insert(inserts);
  }

  const { data: finalMedia } = await supabase
    .from('lost_found_media')
    .select('*')
    .eq('listing_id', input.listingId)
    .order('sort_order', { ascending: true });

  return mapLostFoundListing(updated, (finalMedia || []).map(mapLostFoundMedia));
}

export async function updateLostFoundStatus(
  listingId: string,
  uid: string,
  status: LostFoundStatus,
): Promise<LostFoundListing> {
  const { data, error } = await supabase
    .from('lost_found_listings')
    .update({ status })
    .eq('id', listingId)
    .eq('user_id', uid)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to update listing status.');
  }

  const { data: mediaData } = await supabase
    .from('lost_found_media')
    .select('*')
    .eq('listing_id', listingId)
    .order('sort_order', { ascending: true });

  return mapLostFoundListing(data, (mediaData || []).map(mapLostFoundMedia));
}

export async function deleteLostFoundListing(listingId: string): Promise<void> {
  const { data, error } = await supabase.rpc('delete_lost_found_listing_permanently', {
    p_listing_id: listingId,
  });

  if (error) {
    throw new Error(error.message || 'Unable to permanently delete listing.');
  }

  const queuedPaths = Array.isArray((data as { queuedPaths?: unknown[] })?.queuedPaths)
    ? ((data as { queuedPaths: unknown[] }).queuedPaths.map(String))
    : [];

  if (queuedPaths.length > 0) {
    await cleanupMediaPathsAfterDbChange(queuedPaths);
  }
}

export async function contactLostFoundOwner(input: {
  actor: UserProfile;
  listing: LostFoundListing;
}): Promise<{ conversationId: string; sentInitialMessage: boolean }> {
  const { actor, listing } = input;
  if (actor.uid === listing.userId) {
    throw new Error('This is your own listing.');
  }

  const peer: UserProfile = {
    uid: listing.userId,
    username: listing.ownerUsername || 'student',
    displayName: listing.ownerDisplayName || 'Campus Student',
    avatarUrl: listing.ownerAvatarUrl || '',
    coverUrl: '',
    bio: '',
    college: listing.collegeName,
    collegeVerified: listing.collegeVerified,
    department: '',
    course: '',
    academicYear: '',
    interests: [],
    isPrivate: false,
    onboardingCompleted: true,
    createdAt: null,
    updatedAt: null,
  };

  const conversationId = await ensureConversation(actor, peer);

  // Deduplicate inquiry record so repeated clicks don't spam notifications or duplicate openers
  let isFirstInquiry = false;
  try {
    const { data: existingInquiry } = await supabase
      .from('lost_found_inquiries')
      .select('id')
      .eq('listing_id', listing.id)
      .eq('sender_id', actor.uid)
      .maybeSingle();

    if (!existingInquiry) {
      const { error: insertErr } = await supabase.from('lost_found_inquiries').insert({
        id: makeLfId('lfi'),
        listing_id: listing.id,
        sender_id: actor.uid,
        conversation_id: conversationId,
      });
      if (!insertErr) {
        isFirstInquiry = true;
      }
    }
  } catch {
    isFirstInquiry = true;
  }

  if (isFirstInquiry) {
    const typeLabel = listing.listingType === 'found' ? 'FOUND' : 'LOST';
    const locationPart = listing.location ? ` near ${listing.location}` : '';
    const opener = `Hi ${listing.ownerDisplayName.split(' ')[0] || 'there'}! I'm contacting you about your ${typeLabel} listing for "${listing.itemName}"${locationPart} (${listing.collegeName}).`;

    await sendDirectMessage({
      conversationId,
      messageId: makeLfId('msg'),
      sender: actor,
      recipientId: listing.userId,
      text: opener,
    });

    await createNotification({
      recipientId: listing.userId,
      actor,
      type: 'lost_found',
      title:
        listing.listingType === 'found'
          ? `${actor.displayName} messaged about a found item`
          : `${actor.displayName} has a lead on your lost item`,
      body: `Listing: ${listing.itemName} (${listing.collegeName})`,
      targetType: 'lost_found',
      targetId: listing.id,
    });
  }

  return { conversationId, sentInitialMessage: isFirstInquiry };
}
