// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

#pragma once
#include <stdio.h>
#include <stdlib.h>

#define CHECK(cond)                                                 \
    do                                                              \
    {                                                               \
        if (!(cond))                                                \
        {                                                           \
            fprintf(stderr, "Check failed: %s, file %s, line %d\n", \
                    #cond, __FILE__, __LINE__);                     \
            abort();                                                \
        }                                                           \
    } while (0)