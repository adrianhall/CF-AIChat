export const PAGE_SIZE = 25;

export interface PageLinks {
  self: { href: string };
  first: { href: string };
  last: { href: string };
  prev?: { href: string };
  next?: { href: string };
}

export interface PageMeta {
  page: number;
  per_page: number;
  total_items: number;
  total_pages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  _links: PageLinks;
  _page: PageMeta;
}

function buildUrl(basePath: string, page: number, extraParams?: Record<string, string>): string {
  const params = new URLSearchParams({ page: String(page) });
  if (extraParams) {
    for (const [key, value] of Object.entries(extraParams)) {
      params.set(key, value);
    }
  }
  return `${basePath}?${params.toString()}`;
}

/**
 * Build a paginated response envelope with HATEOAS links and page metadata.
 */
export function buildPaginatedResponse<T>(
  data: T[],
  page: number,
  totalItems: number,
  basePath: string,
  extraParams?: Record<string, string>,
): PaginatedResponse<T> {
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));

  const links: PageLinks = {
    self: { href: buildUrl(basePath, page, extraParams) },
    first: { href: buildUrl(basePath, 1, extraParams) },
    last: { href: buildUrl(basePath, totalPages, extraParams) },
  };

  if (page > 1) {
    links.prev = { href: buildUrl(basePath, page - 1, extraParams) };
  }
  if (page < totalPages) {
    links.next = { href: buildUrl(basePath, page + 1, extraParams) };
  }

  return {
    data,
    _links: links,
    _page: {
      page,
      per_page: PAGE_SIZE,
      total_items: totalItems,
      total_pages: totalPages,
    },
  };
}

/**
 * Resolve the page parameter from a query string value.
 * Supports numeric pages and "last" keyword.
 * Returns 0 if invalid (caller should return 400).
 */
export function resolvePage(pageParam: string | undefined, totalPages: number): number {
  if (!pageParam || pageParam === "") return 1;
  if (pageParam === "last") return Math.max(1, totalPages);
  const num = parseInt(pageParam, 10);
  if (isNaN(num) || num < 1) return 0;
  return num;
}
