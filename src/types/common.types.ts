export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Every paginated list in the API has this shape. */
export interface PaginatedResponse<T> {
  data: T[];
  pagination: Pagination;
}
