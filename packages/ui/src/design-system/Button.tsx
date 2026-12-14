import type { ButtonHTMLAttributes } from 'react';
import styles from './Button.module.css';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' };

export function Button({ variant = 'default', className, type = 'button', ...rest }: Props) {
  return <button type={type} className={[styles.button, styles[variant], className].join(' ')} {...rest} />;
}
