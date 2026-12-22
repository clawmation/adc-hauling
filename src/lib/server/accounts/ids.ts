const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** An id from the browser has to look like one before it reaches the database, which errors on anything else. */
export const isUuid = (id: string): boolean => UUID.test(id)
