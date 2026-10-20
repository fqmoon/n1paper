// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { Button as ButtonPrimitive } from '@base-ui/react/button';
import clsx from 'clsx';

import styles from './Button.module.css';

type ButtonVariant = 'default' | 'ghost' | 'outline' | 'destructive' | 'action' | 'neutral' | 'card';
type ButtonSize = 'default' | 'icon' | 'stretch';

interface ButtonProps extends ButtonPrimitive.Props {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

function Button({ className, variant = 'default', size = 'default', ...props }: ButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={clsx(styles.root, styles[variant], styles[`size-${size}`], className)}
      {...props}
    />
  );
}

export { Button };
export type { ButtonProps, ButtonSize, ButtonVariant };
