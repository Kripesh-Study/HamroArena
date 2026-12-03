function parsePagination(query) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

function paginationMeta(total, page, limit) {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

function listResponse(items, total, page, limit) {
  return { items, pagination: paginationMeta(total, page, limit) };
}

module.exports = { parsePagination, paginationMeta, listResponse };
