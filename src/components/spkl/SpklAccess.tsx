'use client';
import { createContext, useContext } from 'react';
export const SpklAccess = createContext({ write: false, decide: false, id: '' });
export const SpklAccessProvider = SpklAccess.Provider;
export const useSpklAccess = () => useContext(SpklAccess);
