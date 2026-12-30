// heetlak — Firebase Cloud Messaging service worker
importScripts('assets/firebase/firebase-app-compat.js');
importScripts('assets/firebase/firebase-messaging-compat.js');

const firebaseConfig = {
  apiKey: 'AIzaSyDisAx0DorG3e5IXwNp02F1XjtNMt-3Ddw',
  authDomain: 'heetlak.firebaseapp.com',
  projectId: 'heetlak',
  storageBucket: 'heetlak.firebasestorage.app',
  messagingSenderId: '347065359760',
  appId: '1:347065359760:web:494012233b06c841466715',
  measurementId: 'G-PXZD0FVC02'
};

firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const n = (payload && payload.notification) || {};
  const title = n.title || 'heetlak';
  const options = {
    body: n.body || '',
    icon: 'icon.svg',
    data: (payload && payload.data) ? payload.data : {}
  };
  self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) ? event.notification.data.url : '/';
  event.waitUntil(clients.openWindow(url));
});