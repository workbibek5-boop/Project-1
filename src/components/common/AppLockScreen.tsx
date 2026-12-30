/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useClothingWholesale } from '../../context/ClothingWholesaleContext';
import { Lock, Unlock, AlertCircle } from 'lucide-react';

interface AppLockScreenProps {
  onReturnToStore?: () => void;
}

export const AppLockScreen: React.FC<AppLockScreenProps> = ({ onReturnToStore }) => {
  const { settings, unlockWithPin } = useClothingWholesale();
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const success = await unlockWithPin(pin);
    if (!success) {
      setError(true);
      setPin('');
    } else {
      setError(false);
    }
  };

  return (
    <div className="min-h-[75vh] flex flex-col items-center justify-center p-4 bg-[#efebe0] text-[#26364A]">
      <div className="bg-white border border-[#d8d1c2] rounded-3xl p-8 max-w-sm w-full shadow-lg text-center space-y-6">
        <div className="w-14 h-14 bg-[#efebe0] border border-[#c6a87b]/20 text-[#143f2c] rounded-2xl flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7" />
        </div>

        <div>
          <h1 className="text-lg font-bold text-[#143f2c] tracking-tight">{settings.businessName}</h1>
          <p className="text-xs text-slate-500 mt-1">
            Admin terminal locked. Enter your owner PIN to access wholesale POS and management tools.
          </p>
        </div>

        {error && (
          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs flex items-center justify-center gap-1.5 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>Incorrect PIN. Please try again.</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="password"
            maxLength={8}
            autoFocus
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setError(false);
            }}
            placeholder="••••"
            className="w-full bg-[#efebe0]/50 border border-[#d8d1c2] text-center text-2xl font-mono tracking-widest text-[#143f2c] rounded-xl py-3 focus:outline-none focus:ring-2 focus:ring-[#c6a87b] focus:border-[#c6a87b]"
          />

          <button
            type="submit"
            className="w-full min-h-[44px] py-3 bg-[#143f2c] hover:bg-[#143f2c]/90 text-white font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Unlock className="w-4 h-4" />
            <span>Unlock Admin Terminal</span>
          </button>

          {onReturnToStore && (
            <button
              type="button"
              onClick={onReturnToStore}
              className="w-full min-h-[44px] py-2.5 bg-[#efebe0] hover:bg-[#c6a87b]/25 text-[#143f2c] font-semibold text-xs rounded-xl transition-colors cursor-pointer"
            >
              Return to Store Portal
            </button>
          )}
        </form>

        <p className="text-[10px] text-slate-400 font-mono">
          Offline terminal protection · SHA-256 Web Crypto
        </p>
      </div>
    </div>
  );
};
