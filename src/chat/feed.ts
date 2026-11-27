import type {ChatMessage} from './protocol.ts';
export type FeedEntry={message:ChatMessage;at:number};
export const FEED_LIFETIME=8000,FEED_ROWS=3;
/** Local presentation only. Confirmed messages remain in the separate bounded room log. */
export function recentFeed(entries:readonly FeedEntry[],now:number):FeedEntry[]{return entries.filter(e=>now>=e.at&&now-e.at<FEED_LIFETIME).slice(-FEED_ROWS);}
