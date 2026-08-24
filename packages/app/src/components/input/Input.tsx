// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Input as InputPrimitive } from '@base-ui/react/input';
import clsx from 'clsx';
import type * as React from 'react';

import styles from './Input.module.css';

function Input({ className, ...props }: React.ComponentProps<typeof InputPrimitive>) {
  return <InputPrimitive data-slot="input" className={clsx(styles.root, className)} {...props} />;
}

export { Input };
