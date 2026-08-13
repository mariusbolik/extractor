import { ExtractionError } from '../errors';
import { escapeMarkdown } from '../markdown';
import type {
  ExtractedItem,
  ExtractedMedia,
  ExtractionDependencies,
  ExtractionResult,
} from '../types';
import { xProfileHandle } from '../url';

export const X_PROFILE_QUERY = {
  id: 'IGgvgiOx4QZndDHuD3x9TQ',
  name: 'UserByScreenName',
  variables: {},
  features: {
    hidden_profile_subscriptions_enabled: true,
    profile_label_improvements_pcf_label_in_post_enabled: true,
    responsive_web_profile_redirect_enabled: false,
    rweb_tipjar_consumption_enabled: false,
    verified_phone_label_enabled: false,
    subscriptions_verification_info_is_identity_verified_enabled: true,
    subscriptions_verification_info_verified_since_enabled: true,
    highlights_tweets_tab_ui_enabled: true,
    responsive_web_twitter_article_notes_tab_enabled: true,
    subscriptions_feature_can_gift_premium: true,
    creator_subscriptions_tweet_preview_api_enabled: true,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    responsive_web_graphql_timeline_navigation_enabled: true,
  },
  fieldToggles: { withAuxiliaryUserLabels: true },
} as const;

export const X_TWEET_FEATURES = {
  rweb_video_screen_enabled: false,
  profile_label_improvements_pcf_label_in_post_enabled: true,
  responsive_web_profile_redirect_enabled: false,
  rweb_tipjar_consumption_enabled: false,
  verified_phone_label_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  premium_content_api_read_enabled: false,
  communities_web_enable_tweet_community_results_fetch: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  responsive_web_grok_analyze_button_fetch_trends_enabled: false,
  responsive_web_grok_analyze_post_followups_enabled: true,
  responsive_web_jetfuel_frame: true,
  responsive_web_grok_share_attachment_enabled: true,
  responsive_web_grok_annotations_enabled: true,
  articles_preview_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  content_disclosure_indicator_enabled: true,
  content_disclosure_ai_generated_indicator_enabled: true,
  responsive_web_grok_show_grok_translated_post: true,
  responsive_web_grok_analysis_button_from_backend: true,
  post_ctas_fetch_enabled: true,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  responsive_web_grok_image_annotation_enabled: true,
  responsive_web_grok_imagine_annotation_enabled: true,
  responsive_web_grok_community_note_auto_translation_is_enabled: true,
  responsive_web_enhance_cards_enabled: false,
  tweet_awards_web_tipping_enabled: false,
} as const;

const TIMELINE_QUERY = {
  id: 'O0epvwaQPUx-bT9YlqlL6w',
  name: 'UserTweets',
  variables: {
    includePromotedContent: false,
    withQuickPromoteEligibilityTweetFields: false,
    withVoice: true,
    cursor: null,
  },
  features: X_TWEET_FEATURES,
} as const;

type GuestQuery = typeof X_PROFILE_QUERY | typeof TIMELINE_QUERY;

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value: unknown): number | undefined {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(parsed) && (parsed as number) >= 0 ? parsed as number : undefined;
}

function isoDate(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  const timestamp = Date.parse(raw);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

function graphqlUrl(query: GuestQuery, variables: Record<string, unknown>): URL {
  const endpoint = new URL(`https://api.x.com/graphql/${query.id}/${query.name}`);
  endpoint.searchParams.set('variables', JSON.stringify({ ...query.variables, ...variables }));
  endpoint.searchParams.set('features', JSON.stringify(query.features));
  if ('fieldToggles' in query) {
    endpoint.searchParams.set('fieldToggles', JSON.stringify(query.fieldToggles));
  }
  return endpoint;
}

async function guestQuery(
  query: GuestQuery,
  variables: Record<string, unknown>,
  dependencies: ExtractionDependencies,
): Promise<Record<string, unknown>> {
  if (!dependencies.xGuestFetcher) {
    throw new ExtractionError('upstream_error', 'X profile extraction is unavailable in this runtime.', 502);
  }

  let response: Response;
  try {
    response = await dependencies.xGuestFetcher(graphqlUrl(query, variables), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ExtractionError('timeout', 'X took too long to respond.', 504);
    }
    throw new ExtractionError('upstream_error', 'X could not return that public profile.', 502);
  }

  if (response.status === 429) {
    const retryAfter = Number(response.headers.get('Retry-After') || 60);
    throw new ExtractionError('rate_limited', 'X temporarily rate-limited public profile access.', 429, retryAfter);
  }
  if (!response.ok) {
    throw new ExtractionError('upstream_error', 'X could not return that public profile.', 502);
  }

  try {
    const payload = await response.json();
    const result = object(payload);
    if (!result) throw new Error('invalid response');
    return result;
  } catch {
    throw new ExtractionError('upstream_error', 'X returned invalid public profile data.', 502);
  }
}

function unwrapTweet(value: unknown): Record<string, unknown> | null {
  const result = object(value);
  if (!result) return null;
  if (result.__typename === 'Tweet') return result;
  if (result.__typename === 'TweetWithVisibilityResults') return object(result.tweet);
  return null;
}

function timelineTweets(payload: Record<string, unknown>): Record<string, unknown>[] {
  const tweets: Record<string, unknown>[] = [];
  const ids = new Set<string>();
  const stack: unknown[] = [payload];
  const visited = new Set<object>();

  while (stack.length > 0 && tweets.length < 20) {
    const value = stack.pop();
    if (!value || typeof value !== 'object' || visited.has(value)) continue;
    visited.add(value);
    const record = object(value);
    if (!record) continue;

    if (record.__typename === 'TimelineTweet') {
      const tweetResults = object(record.tweet_results);
      const tweet = unwrapTweet(tweetResults?.result);
      const id = text(tweet?.rest_id) || text(object(tweet?.legacy)?.id_str);
      if (tweet && id && !ids.has(id)) {
        ids.add(id);
        tweets.push(tweet);
      }
      continue;
    }

    for (const child of Object.values(record)) {
      if (Array.isArray(child)) stack.push(...child);
      else if (child && typeof child === 'object') stack.push(child);
    }
  }

  return tweets;
}

function xMedia(legacy: Record<string, unknown> | null): { media: ExtractedMedia[]; types: Set<string> } {
  const extended = object(legacy?.extended_entities);
  const media: ExtractedMedia[] = [];
  const types = new Set<string>();
  for (const value of list(extended?.media)) {
    const item = object(value);
    if (!item) continue;
    const type = text(item.type);
    if (type) types.add(type);
    if (type !== 'photo') continue;
    const url = text(item.media_url_https);
    if (!url) continue;
    const original = object(item.original_info);
    const width = count(original?.width);
    const height = count(original?.height);
    media.push({
      type: 'image',
      url,
      ...(text(item.ext_alt_text) ? { alt: text(item.ext_alt_text) } : {}),
      ...(width && width > 0 ? { width } : {}),
      ...(height && height > 0 ? { height } : {}),
    });
  }
  return { media: media.slice(0, 20), types };
}

function tweetItem(tweet: Record<string, unknown>, fallbackHandle: string): ExtractedItem | null {
  const legacy = object(tweet.legacy);
  const noteTweet = object(object(object(tweet.note_tweet)?.note_tweet_results)?.result);
  const body = text(noteTweet?.text) || text(legacy?.full_text) || text(legacy?.text);
  const id = text(tweet.rest_id) || text(legacy?.id_str);
  if (!body || !id) return null;

  const userResult = object(object(object(tweet.core)?.user_results)?.result);
  const userCore = object(userResult?.core);
  const userLegacy = object(userResult?.legacy);
  const handle = text(userCore?.screen_name) || text(userLegacy?.screen_name) || fallbackHandle;
  const displayName = text(userCore?.name) || text(userLegacy?.name);
  const author = displayName ? `${displayName} (@${handle})` : `@${handle}`;
  const canonicalUrl = `https://x.com/${handle}/status/${id}`;
  const { media, types } = xMedia(legacy);
  const entities = object(legacy?.entities);
  const hashtags = list(entities?.hashtags).flatMap((entry) => {
    const tag = text(object(entry)?.text).replace(/^#/, '');
    return tag ? [tag] : [];
  }).slice(0, 50);
  const quoted = unwrapTweet(object(legacy?.quoted_status_result)?.result ?? object(tweet.quoted_status_result)?.result);
  const quotedLegacy = object(quoted?.legacy);
  const quotedId = text(quoted?.rest_id) || text(quotedLegacy?.id_str);
  const quotedUser = object(object(object(quoted?.core)?.user_results)?.result);
  const quotedHandle = text(object(quotedUser?.core)?.screen_name) || text(object(quotedUser?.legacy)?.screen_name);
  const quotedPostUrl = quotedId && quotedHandle ? `https://x.com/${quotedHandle}/status/${quotedId}` : undefined;
  const inReplyToId = text(legacy?.in_reply_to_status_id_str);
  const inReplyToHandle = text(legacy?.in_reply_to_screen_name) || 'i';
  const views = object(tweet.views);
  const avatar = text(object(userResult?.avatar)?.image_url) || text(userLegacy?.profile_image_url_https);
  const content = [
    `# Post by ${escapeMarkdown(author)}`,
    escapeMarkdown(body),
    types.has('video') || types.has('animated_gif') ? `[View attached media](${canonicalUrl})` : '',
    `[View on X](${canonicalUrl})`,
  ].filter(Boolean).join('\n\n');

  return {
    type: 'post',
    source: 'x',
    id,
    url: canonicalUrl,
    title: `Post by @${handle}`,
    author,
    publishedAt: isoDate(legacy?.created_at),
    content,
    media,
    attributes: {
      handle: `@${handle}`,
      ...(avatar ? { authorImageUrl: avatar } : {}),
      ...(text(legacy?.lang) ? { language: text(legacy?.lang) } : {}),
      ...(typeof userResult?.is_blue_verified === 'boolean' ? { verified: userResult.is_blue_verified } : {}),
      ...(typeof legacy?.possibly_sensitive === 'boolean' ? { sensitive: legacy.possibly_sensitive } : {}),
      ...(inReplyToId ? { inReplyToUrl: `https://x.com/${inReplyToHandle}/status/${inReplyToId}` } : {}),
      ...(quotedPostUrl ? { quotedPostUrl } : {}),
      ...(hashtags.length ? { hashtags: [...new Set(hashtags)] } : {}),
      ...(count(legacy?.favorite_count) !== undefined ? { likeCount: count(legacy?.favorite_count)! } : {}),
      ...(count(legacy?.reply_count) !== undefined ? { replyCount: count(legacy?.reply_count)! } : {}),
      ...(count(legacy?.retweet_count) !== undefined ? { repostCount: count(legacy?.retweet_count)! } : {}),
      ...(count(legacy?.quote_count) !== undefined ? { quoteCount: count(legacy?.quote_count)! } : {}),
      ...(count(views?.count) !== undefined ? { viewCount: count(views?.count)! } : {}),
      ...(types.size > 1 ? { mediaType: 'mixed' as const }
        : types.has('photo') ? { mediaType: 'image' as const }
          : types.has('video') || types.has('animated_gif') ? { mediaType: 'video' as const }
            : { mediaType: 'text' as const }),
    },
  };
}

function newestPostsFirst(left: ExtractedItem, right: ExtractedItem): number {
  const leftTimestamp = left.publishedAt ? Date.parse(left.publishedAt) : Number.NaN;
  const rightTimestamp = right.publishedAt ? Date.parse(right.publishedAt) : Number.NaN;
  if (Number.isFinite(leftTimestamp) && Number.isFinite(rightTimestamp) && leftTimestamp !== rightTimestamp) {
    return rightTimestamp - leftTimestamp;
  }
  if (Number.isFinite(leftTimestamp) !== Number.isFinite(rightTimestamp)) {
    return Number.isFinite(rightTimestamp) ? 1 : -1;
  }
  const leftId = left.id ?? '';
  const rightId = right.id ?? '';
  return rightId.length - leftId.length || rightId.localeCompare(leftId);
}

export async function extractXProfile(
  url: URL,
  dependencies: ExtractionDependencies = {},
): Promise<ExtractionResult> {
  const requestedHandle = xProfileHandle(url);
  if (!requestedHandle) {
    throw new ExtractionError('invalid_url', 'Enter a public X profile URL.', 400);
  }

  const profilePayload = await guestQuery(X_PROFILE_QUERY, { screen_name: requestedHandle }, dependencies);
  const profileData = object(profilePayload.data);
  const user = object(object(profileData?.user)?.result);
  if (user?.__typename === 'UserUnavailable') {
    throw new ExtractionError('not_found', 'The X profile is unavailable, private, or deleted.', 404);
  }
  if (!user || user.__typename !== 'User') {
    throw new ExtractionError('not_found', 'No public X profile was found.', 404);
  }

  const restId = text(user.rest_id);
  const core = object(user.core);
  const legacy = object(user.legacy);
  const handle = text(core?.screen_name) || text(legacy?.screen_name) || requestedHandle;
  const name = text(core?.name) || text(legacy?.name) || handle;
  const profileBio = object(user.profile_bio);
  const biography = text(profileBio?.description) || text(legacy?.description);
  if (!restId) throw new ExtractionError('upstream_error', 'X returned invalid public profile data.', 502);

  const timelinePayload = await guestQuery(TIMELINE_QUERY, {
    userId: restId,
    count: 20,
    cursor: null,
  }, dependencies);
  const items = timelineTweets(timelinePayload)
    .map((tweet) => tweetItem(tweet, handle))
    .filter((item): item is ExtractedItem => item !== null)
    .sort(newestPostsFirst)
    .slice(0, 20);
  const relationshipCounts = object(user.relationship_counts);
  const tweetCounts = object(user.tweet_counts);
  const verification = object(user.verification);
  const avatar = text(object(user.avatar)?.image_url) || text(legacy?.profile_image_url_https);
  const banner = text(object(user.banner)?.image_url) || text(legacy?.profile_banner_url);
  const author = `${name} (@${handle})`;
  const canonicalUrl = `https://x.com/${handle}`;
  const title = `${name} (@${handle})`;
  const profileMedia: ExtractedMedia[] = [
    ...(avatar ? [{ type: 'image' as const, url: avatar, alt: `${name} profile image` }] : []),
    ...(banner ? [{ type: 'image' as const, url: banner, alt: `${name} profile banner` }] : []),
  ];
  const content = [
    `# ${escapeMarkdown(title)}`,
    biography ? escapeMarkdown(biography) : '',
    ...items.map((item) => [
      `## [${escapeMarkdown(item.title ?? 'Post')}](${item.url})`,
      item.publishedAt ? `Published ${item.publishedAt}` : '',
      item.content,
    ].filter(Boolean).join('\n\n')),
  ].filter(Boolean).join('\n\n---\n\n');

  return {
    type: 'profile',
    source: 'x',
    id: restId,
    url: canonicalUrl,
    title,
    author,
    publishedAt: items[0]?.publishedAt ?? null,
    content,
    media: profileMedia,
    attributes: {
      handle: `@${handle}`,
      ...(biography ? { biography } : {}),
      verified: Boolean(verification?.is_blue_verified || verification?.verified_type || user.is_blue_verified),
      ...(count(relationshipCounts?.followers ?? legacy?.followers_count) !== undefined
        ? { followerCount: count(relationshipCounts?.followers ?? legacy?.followers_count)! }
        : {}),
      ...(count(relationshipCounts?.following ?? legacy?.friends_count) !== undefined
        ? { followingCount: count(relationshipCounts?.following ?? legacy?.friends_count)! }
        : {}),
      ...(count(tweetCounts?.tweets ?? legacy?.statuses_count) !== undefined
        ? { postCount: count(tweetCounts?.tweets ?? legacy?.statuses_count)! }
        : {}),
    },
    items,
    method: 'x-guest',
  };
}
