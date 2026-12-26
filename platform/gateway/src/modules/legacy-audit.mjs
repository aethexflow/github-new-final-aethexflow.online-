export function clampNumber(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

// Parses YouTube's ISO 8601 video duration (e.g. "PT1M45S", "PT38S") into
// total seconds. Returns 0 for anything unparseable rather than throwing,
// since a bad/missing duration should never break the audit.
export function parseISODuration(iso) {
  if (!iso) return 0;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!match) return 0;
  const [, h, m, s] = match;
  return (Number(h) || 0) * 3600 + (Number(m) || 0) * 60 + (Number(s) || 0);
}

// YouTube's own cutoff for Shorts eligibility is 3 minutes (raised from 60s
// in 2024). Used purely to pick the right thumbnail aspect ratio in the
// report — not part of the scoring logic.
export function isShortVideo(durationSeconds) {
  return durationSeconds > 0 && durationSeconds <= 180;
}

// Standard fixed YouTube video category IDs (these never change — they are
// a public, documented enum, not something fetched per-channel).
export const YT_CATEGORY_MAP = {
  1: 'Film & Animation', 2: 'Autos & Vehicles', 10: 'Music', 15: 'Pets & Animals',
  17: 'Sports', 18: 'Short Movies', 19: 'Travel & Events', 20: 'Gaming',
  21: 'Videoblogging', 22: 'People & Blogs', 23: 'Comedy', 24: 'Entertainment',
  25: 'News & Politics', 26: 'Howto & Style', 27: 'Education',
  28: 'Science & Technology', 29: 'Nonprofits & Activism',
};
export function categoryName(id) {
  return YT_CATEGORY_MAP[String(id)] || 'Other';
}

// Groups a list of YouTube video resources by category and returns each
// group's video count and total views — used to find a channel's primary
// content category and, for the paid tier, which category actually earns
// the most views (not just the most uploads).
export function categorizeVideos(videos) {
  const groups = new Map();
  for (const v of videos) {
    const id = v.snippet?.categoryId;
    const name = categoryName(id);
    const views = Number(v.statistics?.viewCount || 0);
    const g = groups.get(name) || { name, count: 0, views: 0 };
    g.count += 1;
    g.views += views;
    groups.set(name, g);
  }
  return [...groups.values()].sort((a, b) => b.views - a.views);
}

function median(nums) {
  if (!nums.length) return 0;
  const a = [...nums].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function daysBetween(a, b) {
  return Math.max(0, (new Date(a) - new Date(b)) / 86400000);
}

export function scoreAudit(channel, videos) {
  const subs = channel.statistics?.hiddenSubscriberCount ? null : Number(channel.statistics?.subscriberCount ?? 0);
  const viewNums = videos.map(v => Number(v.statistics?.viewCount || 0));
  const likeNums = videos.map(v => Number(v.statistics?.likeCount || 0));
  const commentNums = videos.map(v => Number(v.statistics?.commentCount || 0));
  const avgViews = viewNums.length ? viewNums.reduce((a,b)=>a+b,0)/viewNums.length : 0;
  const medianViews = median(viewNums);
  const avgEngagement = videos.length && avgViews ? ((likeNums.reduce((a,b)=>a+b,0)+commentNums.reduce((a,b)=>a+b,0)) / videos.length) / avgViews : 0;
  const titled = videos.filter(v => (v.snippet?.title || '').trim().length >= 20).length;
  const descriptions = videos.filter(v => (v.snippet?.description || '').trim().length >= 120).length;
  const tags = videos.filter(v => Array.isArray(v.snippet?.tags) && v.snippet.tags.length >= 3).length;
  const recent = videos.map(v => new Date(v.snippet?.publishedAt)).filter(d => !Number.isNaN(d.getTime())).sort((a,b)=>a-b);
  let cadence = null;
  if (recent.length >= 2) cadence = daysBetween(recent[recent.length - 1], recent[0]) / (recent.length - 1);

  const viewsScore = subs ? clampNumber((avgViews / subs) * 30, 0, 30) : (avgViews > 0 ? 15 : 0);
  const metadataScore = ((titled / Math.max(1,videos.length))*10) + ((descriptions / Math.max(1,videos.length))*8) + ((tags / Math.max(1,videos.length))*5);
  const engagementScore = clampNumber(avgEngagement * 1000, 0, 22);
  const cadenceScore = cadence == null ? 4 : cadence <= 3 ? 15 : cadence <= 7 ? 12 : cadence <= 14 ? 8 : cadence <= 30 ? 5 : 2;
  const score = videos.length ? Math.round(clampNumber(viewsScore + metadataScore + engagementScore + cadenceScore, 0, 100)) : null;
  const grade = score === null ? null : score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'E';

  const opportunities = [];
  if (titled / Math.max(1,videos.length) < 0.8) opportunities.push('Tighten titles around a clear viewer promise and topic intent.');
  if (descriptions / Math.max(1,videos.length) < 0.7) opportunities.push('Strengthen descriptions with context, keywords, links and useful chaptering where relevant.');
  if (tags / Math.max(1,videos.length) < 0.6) opportunities.push('Use focused topic entities and supporting metadata instead of broad, repetitive tags.');
  if (cadence != null && cadence > 14) opportunities.push('Increase publishing consistency or use a sustainable schedule that the audience can anticipate.');
  if (subs && avgViews / subs < 0.15) opportunities.push('Investigate topic selection, packaging and audience alignment because recent views are modest relative to subscriber base.');
  if (!videos.length) opportunities.push('No recent public video data was available. A score cannot be calculated.');
  else if (!opportunities.length) opportunities.push('No major issue detected by these heuristics; test topic and packaging changes against real results.');

  // Positive counterpart to "opportunities" — what's already working, stated
  // only when the underlying number actually supports it. Nothing here is
  // invented; each line maps to a real computed metric above.
  const strengths = [];
  if (videos.length && titled / videos.length >= 0.8) strengths.push('Most titles are detailed enough to give search and viewers real context.');
  if (videos.length && descriptions / videos.length >= 0.7) strengths.push('Descriptions are generally substantial rather than left blank.');
  if (cadence != null && cadence <= 10) strengths.push(`Upload cadence is consistent, averaging about every ${Math.round(cadence)} day(s).`);
  if (avgEngagement * 100 >= 2) strengths.push(`Recent public engagement rate is ${(avgEngagement * 100).toFixed(2)}% across the analyzed sample.`);
  if (subs && avgViews / subs >= 0.15) strengths.push('Recent videos are reaching a strong share of the subscriber base.');
  if (medianViews > 0 && avgViews > 0 && medianViews / avgViews >= 0.6) strengths.push('View counts are fairly consistent across recent uploads rather than relying on one outlier video.');
  if (!strengths.length && videos.length) strengths.push('Not enough strong public signals to establish a specific strength.');

  const categories = categorizeVideos(videos);
  const shortsCount = videos.filter(v => isShortVideo(parseISODuration(v.contentDetails?.duration))).length;

  return {
    score, grade,
    metrics: {
      subscribers: subs,
      durationUnderThreeMinutesCount: shortsCount,
      totalChannelViews: Number(channel.statistics?.viewCount || 0),
      videoCount: Number(channel.statistics?.videoCount || 0),
      videosAnalyzed: videos.length,
      averageViews: Math.round(avgViews),
      medianViews: Math.round(medianViews),
      avgEngagementRate: Number((avgEngagement * 100).toFixed(2)),
      titleCoverage: Number(((titled/Math.max(1,videos.length))*100).toFixed(0)),
      descriptionCoverage: Number(((descriptions/Math.max(1,videos.length))*100).toFixed(0)),
      tagsCoverage: Number(((tags/Math.max(1,videos.length))*100).toFixed(0)),
      averageDaysBetweenUploads: cadence == null ? null : Number(cadence.toFixed(1)),
      primaryCategory: categories[0]?.name || null
    },
    opportunities,
    strengths,
    methodology: 'Public YouTube Data API v3 channel and up to 50 recent-video metadata/statistics. Subscriber count can be hidden. This is an AethexFlow heuristic, not an official YouTube score. Lifetime view counts mix videos of different ages; it cannot measure CTR, impressions, retention or audience demographics from public data.'
  };
}

