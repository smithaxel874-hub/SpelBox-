import { createUser } from './auth.mjs';
const { OWNER_EMAIL, OWNER_PASSWORD } = process.env;
createUser(OWNER_EMAIL, OWNER_PASSWORD, 'OWNER');
console.log('Propriétaire créé');
