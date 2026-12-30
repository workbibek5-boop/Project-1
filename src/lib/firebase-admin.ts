/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Backend Firebase Admin ID token verifier (Cloud SQL integration)
 */
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

export const adminAuth = getAuth(adminApp);
