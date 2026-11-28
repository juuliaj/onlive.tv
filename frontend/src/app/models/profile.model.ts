import { User } from './user.model';

export type Profile = User;

export interface ProfileUpdateResponse extends Profile {
  accessToken: string;
}
