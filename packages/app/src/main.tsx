// SPDX-License-Identifier: MIT
// Copyright (c) 2026 fqmoon (https://github.com/fqmoon)

import { createRoot } from 'react-dom/client';

import { App } from './app';
import './style.css';

createRoot(document.querySelector('#root')!).render(<App />);
