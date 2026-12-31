export interface ProxyResponse {
  status: number;
  contentType: string;
  body: string | Uint8Array;
  contentEncoding?: 'gzip';
}
export declare const SOURCE_PROXY_PATH: string;
export declare function resolveAllowlistedSource(sourceId: string, currentYear?: number): string | undefined;
export declare function sourceProxyUrl(sourceId: string): string;
export declare function fetchAllowlistedSource(sourceId: string, fetcher?: typeof fetch, timeoutMs?: number): Promise<ProxyResponse>;
