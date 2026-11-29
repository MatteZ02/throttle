import {useEffect} from 'react';
import {AppState} from 'react-native';
import {LinkService} from '../../driverLink/LinkService';

// The driver link's socket follows the app like the central unit's: bye and
// closed in the background, reopened in the foreground (contract section 2).
export const useLinkLifecycle = (link: LinkService): void => {
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        link.suspend();
      } else if (state === 'active') {
        link.resume();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [link]);
};
