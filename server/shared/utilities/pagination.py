"""
Standard pagination class aligned 1:1 with frontend `PaginatedResponse<T>`:
{
  "items": [...],
  "total": 100,
  "page": 1,
  "pageSize": 25,
  "totalPages": 4
}
"""

from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response


class StandardResultsSetPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = 'pageSize'
    max_page_size = 200

    def get_paginated_response(self, data: list) -> Response:
        return Response(
            {
                'items': data,
                'total': self.page.paginator.count,
                'page': self.page.number,
                'page_size': self.get_page_size(self.request),
                'total_pages': self.page.paginator.num_pages,
            }
        )
