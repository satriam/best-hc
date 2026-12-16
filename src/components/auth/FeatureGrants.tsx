'use client';

import { createContext, useContext } from 'react';
import { allowsAction, type FeatureAction } from '@/lib/features';

export const FeatureGrants = createContext<string[]>([]);
export const FeatureGrantsProvider = FeatureGrants.Provider;

export function useFeatureGrants() {
  const grants = useContext(FeatureGrants);
  return (key: string, action: FeatureAction) => allowsAction(grants, key, action);
}
