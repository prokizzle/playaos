import type { ImageProps } from 'expo-image';
import type { ApplicationStatus } from '@/types/auth';

type StatusImageSource = NonNullable<ImageProps['source']>;

export const STATUS_IMAGES: Record<ApplicationStatus, StatusImageSource> = {
  none: require('@/assets/images/camp/cat-stuff.png') as StatusImageSource,
  draft: require('@/assets/images/camp/cat-stuff.png') as StatusImageSource,
  pending: require('@/assets/images/camp/leggo-my-ego.png') as StatusImageSource,
  invite_sent: require('@/assets/images/camp/leggo-my-ego.png') as StatusImageSource,
  interview_scheduled: require('@/assets/images/camp/fancy-cat.png') as StatusImageSource,
  interviewed: require('@/assets/images/camp/disco-cat.png') as StatusImageSource,
  approved: require('@/assets/images/camp/waffle-eyes-cat.png') as StatusImageSource,
  rejected: require('@/assets/images/camp/fire-cat.jpg') as StatusImageSource,
  waitlisted: require('@/assets/images/camp/laser-cat-green.png') as StatusImageSource,
};

export const SUBMIT_SUCCESS_IMAGE =
  require('@/assets/images/camp/waffle-eyes-cat.png') as StatusImageSource;
