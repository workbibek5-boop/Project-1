/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Component, lazy } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';

const RELOAD_GUARD_KEY = 'vanguard_module_reload_ts';
const RELOAD_COOLDOWN_MS = 15000;
const failedModuleResetters = new Set<() => void>();

export function resetFailedLazyModules(): void {
  for (const resetIfFailed of failedModuleResetters) {
    resetIfFailed();
  }
}

function isModuleImportError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    msg.includes('importing a module script failed') ||
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk') ||
    msg.includes('outdated optimize dep')
  );
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Wraps React.lazy with automatic transient retries, a one-time loop-guarded
 * hard reload when a dev-server restart or new deploy invalidates old chunk URLs,
 * and fresh lazy re-instantiation on manual retry for failed modules only.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.ComponentType<React.ComponentProps<T>> {
  let hasLoaded = false;
  let hasFailed = false;

  const loadWithRetry = async (): Promise<{ default: T }> => {
    hasFailed = false;
    const delays = [250, 600];
    let lastError: unknown;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const mod = await importer();
        hasLoaded = true;
        hasFailed = false;
        return mod;
      } catch (err) {
        lastError = err;
        if (!isModuleImportError(err) || attempt >= delays.length) {
          break;
        }
        await wait(delays[attempt]);
      }
    }

    if (typeof window !== 'undefined' && isModuleImportError(lastError)) {
      try {
        const lastReload = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) || '0');
        const now = Date.now();
        if (!lastReload || now - lastReload > RELOAD_COOLDOWN_MS) {
          window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
          window.location.reload();
          // Keep Suspense pending briefly while browser navigates
          await new Promise<never>(() => {});
        }
      } catch {
        // Fallback to ErrorBoundary UI if sessionStorage/reload is restricted
      }
    }

    hasFailed = true;
    throw lastError;
  };

  let LazyComponent = lazy(loadWithRetry);

  failedModuleResetters.add(() => {
    if (hasFailed && !hasLoaded) {
      hasFailed = false;
      LazyComponent = lazy(loadWithRetry);
    }
  });

  const RetryableLazy: React.FC<React.ComponentProps<T>> = (props) => {
    const CurrentLazy = LazyComponent;
    return <CurrentLazy {...(props as any)} />;
  };

  return RetryableLazy;
}

interface ModuleErrorBoundaryProps {
  children: React.ReactNode;
  fallbackLabel?: string;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ModuleErrorBoundary extends Component<ModuleErrorBoundaryProps, ModuleErrorBoundaryState> {
  constructor(props: ModuleErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ModuleErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: (error as any)?.message || String(error || 'Module failed to load'),
    };
  }

  private handleRetry = () => {
    resetFailedLazyModules();
    this.setState({ hasError: false, errorMessage: '' });
  };

  private handleReload = () => {
    try {
      window.sessionStorage.removeItem(RELOAD_GUARD_KEY);
    } catch {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-white border border-[#d8d1c2] rounded-2xl p-6 text-center shadow-2xs max-w-lg mx-auto my-4">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2.5" />
          <h3 className="text-sm font-bold text-[#143f2c] mb-1">
            {this.props.fallbackLabel || 'Module update detected'}
          </h3>
          <p className="text-xs text-slate-500 mb-4">
            A cached script could not be loaded. Click Retry or Reload to sync with the latest version.
          </p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="min-h-[40px] px-4 py-2 border border-[#d8d1c2] bg-white hover:bg-[#efebe0] text-[#143f2c] text-xs font-semibold rounded-xl cursor-pointer transition-colors"
            >
              Retry Module
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="min-h-[40px] px-4 py-2 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white text-xs font-semibold rounded-xl cursor-pointer flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload App</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
