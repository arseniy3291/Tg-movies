#pragma once

#include <stddef.h>
#include <stdint.h>

typedef struct {
    const uint8_t *data;
    size_t length;
} CineGramCatalogBuffer;

CineGramCatalogBuffer cinegram_catalog_run(int32_t operation, const uint8_t *data, size_t length);
CineGramCatalogBuffer cinegram_catalog_movie(const char *id, const uint8_t *film, size_t film_length, const uint8_t *staff, size_t staff_length);
void cinegram_catalog_free(CineGramCatalogBuffer buffer);
