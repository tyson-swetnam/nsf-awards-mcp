# NSF Award API endpoints

* [GET /awards.json](award-search.md) - The NSF Award API search endpoint, which returns one page of award records that match a set of query parameters, with a total match count.
* [GET /awards/{id}.json](award-by-id.md) - The NSF Award API detail endpoint, which returns the full record of one award by its numeric id, or an empty list when the id matches nothing.
* [GET /awards/{id}/projectoutcomes.json](project-outcomes.md) - The NSF Award API outcomes endpoint, which returns an award's full record including the Project Outcomes Report HTML when the PI has filed one.

# NSF Award API behaviour and limits

* [NSF API search parameters](search-parameters.md) - The query parameters of the NSF Award API search endpoint as this project has verified them: which filter, which the API rejects or ignores, how tool inputs map to them, and the per-field quoting and name-matching rules.
* [NSF API response format](response-format.md) - The shape of NSF Award API responses as observed live: the response envelope, string-typed record values and field quirks, in-band serviceNotification errors, missing records, and how the client normalizes each one.
* [NSF API paging and limits](paging-and-limits.md) - How the NSF Award API pages search results: the 0-based offset, the rpp page size, the totalCount cap of 10,000, the AwardAPI-004 failure past that cap, result ordering, and how the client and tools work within these limits.
