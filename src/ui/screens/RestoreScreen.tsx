import {useRouter} from 'expo-router';
import {useState} from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {pickBackup, settingsAccess} from '../../backup/backupFiles';
import {BackupContents, ReadBackupResult} from '../../backup/backupFormat';
import {restoreBackup} from '../../backup/restoreBackup';
import {useLibraryStore} from '../../store/libraryStore';
import {useSettingsStore} from '../../store/settingsStore';
import {strings} from '../../strings';
import {useTheme} from '../../theme';
import {useServices} from '../AppServices';
import {AppButton} from '../components/AppButton';
import {Icon} from '../components/Icon';
import {ScreenFrame} from '../components/ScreenFrame';

type Step =
  | {kind: 'start'; message: string | null}
  | {kind: 'reading'}
  | {kind: 'preview'; fileName: string; backup: BackupContents}
  | {kind: 'restoring'}
  | {kind: 'done'; backup: BackupContents; settingsRestored: boolean};

const problemText = (result: ReadBackupResult): string => {
  if (result.ok) {
    return '';
  }
  switch (result.reason) {
    case 'notBackup':
      return strings.backup.notBackup;
    case 'invalid':
      return strings.backup.invalid;
    case 'newer':
      return strings.backup.newer(result.formatVersion);
  }
};

const formatDate = (iso: string): string => {
  if (iso === '') {
    return strings.backup.unknown;
  }
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
};

// Restores a Throttle backup: choose the file, check what it contains,
// confirm, then the whole library is replaced (all or nothing). Settings
// are restored only if asked for.
export const RestoreScreen = () => {
  const {colors, spacing, radii, fontSizes, minTouchTarget} = useTheme();
  const router = useRouter();
  const {library, manager} = useServices();
  const [step, setStep] = useState<Step>({kind: 'start', message: null});
  const [alsoSettings, setAlsoSettings] = useState(false);
  const entries = useLibraryStore((state) => state.order.length);

  const choose = async () => {
    setStep({kind: 'reading'});
    const picked = await pickBackup();
    if (picked.status === 'cancelled') {
      setStep({kind: 'start', message: null});
      return;
    }
    if (!picked.result.ok) {
      setStep({kind: 'start', message: problemText(picked.result)});
      return;
    }
    setAlsoSettings(false);
    setStep({
      kind: 'preview',
      fileName: picked.fileName,
      backup: picked.result.backup,
    });
  };

  const restore = async (backup: BackupContents) => {
    setStep({kind: 'restoring'});
    const {host, port} = useSettingsStore.getState();
    try {
      const result = await restoreBackup(
        library,
        backup,
        alsoSettings,
        settingsAccess,
      );
      const next = useSettingsStore.getState();
      if (next.host !== host || next.port !== port) {
        manager.connect(next.host, next.port);
      }
      setStep({
        kind: 'done',
        backup,
        settingsRestored: result.settingsRestored,
      });
    } catch {
      setStep({kind: 'start', message: strings.backup.failed});
    }
  };

  const textStyle = {color: colors.textPrimary, fontSize: fontSizes.body};
  const secondaryStyle = {
    color: colors.textSecondary,
    fontSize: fontSizes.small,
  };
  const heading = (text: string) => (
    <Text
      accessibilityRole="header"
      style={{
        color: colors.textPrimary,
        fontSize: fontSizes.large,
        fontWeight: '700',
      }}
    >
      {text}
    </Text>
  );

  const content = (() => {
    switch (step.kind) {
      case 'start':
        return (
          <>
            <Text style={textStyle}>{strings.backup.restoreIntro}</Text>
            {step.message !== null && (
              <Text
                accessibilityLiveRegion="polite"
                style={{
                  color: colors.statusShortCircuit,
                  fontSize: fontSizes.body,
                }}
              >
                {step.message}
              </Text>
            )}
            <AppButton
              label={strings.backup.choose}
              icon="file-restore"
              onPress={() => {
                choose().catch(() => {
                  setStep({kind: 'start', message: strings.backup.invalid});
                });
              }}
            />
          </>
        );
      case 'reading':
      case 'restoring':
        return (
          <View style={[styles.busy, {gap: spacing.md}]}>
            <ActivityIndicator size="large" color={colors.accent} />
            <Text style={textStyle}>
              {step.kind === 'reading'
                ? strings.backup.reading
                : strings.backup.restoring}
            </Text>
          </View>
        );
      case 'preview': {
        const {manifest, settings} = step.backup;
        return (
          <>
            {heading(strings.backup.contentsTitle)}
            <View style={{gap: spacing.xs}}>
              <Text style={[textStyle, styles.bold]}>{step.fileName}</Text>
              <Text style={textStyle}>
                {strings.backup.counts(
                  manifest.locos,
                  manifest.consists,
                  manifest.photos,
                )}
              </Text>
              <Text style={textStyle}>
                {strings.backup.created(formatDate(manifest.createdAt))}
              </Text>
              <Text style={textStyle}>
                {strings.backup.appVersion(
                  manifest.appVersion === ''
                    ? strings.backup.unknown
                    : manifest.appVersion,
                )}
              </Text>
            </View>
            {settings === null ? (
              <Text style={secondaryStyle}>{strings.backup.noSettings}</Text>
            ) : (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{checked: alsoSettings}}
                onPress={() => {
                  setAlsoSettings(!alsoSettings);
                }}
                style={[
                  styles.option,
                  {
                    minHeight: minTouchTarget,
                    gap: spacing.md,
                    padding: spacing.sm,
                    borderRadius: radii.md,
                    borderColor: alsoSettings ? colors.accent : colors.border,
                    backgroundColor: colors.surface,
                  },
                ]}
              >
                <Icon
                  name={
                    alsoSettings ? 'checkbox-marked' : 'checkbox-blank-outline'
                  }
                  size={fontSizes.title}
                  color={alsoSettings ? colors.accent : colors.textSecondary}
                />
                <View style={styles.flex}>
                  <Text style={textStyle}>{strings.backup.alsoSettings}</Text>
                  <Text style={secondaryStyle}>
                    {strings.backup.alsoSettingsHint}
                  </Text>
                </View>
              </Pressable>
            )}
            <Text style={[textStyle, styles.bold]}>
              {strings.backup.replaceWarning(strings.library.entries(entries))}
            </Text>
            <AppButton
              label={strings.backup.restore}
              icon="check"
              onPress={() => {
                restore(step.backup).catch(() => {
                  setStep({kind: 'start', message: strings.backup.failed});
                });
              }}
            />
            <AppButton
              label={strings.backup.cancel}
              variant="outline"
              onPress={() => {
                setStep({kind: 'start', message: null});
              }}
            />
          </>
        );
      }
      case 'done':
        return (
          <>
            {heading(strings.backup.doneTitle)}
            <Text style={textStyle} accessibilityLiveRegion="polite">
              {strings.backup.done(
                step.backup.library.locos.length,
                step.backup.library.consists.length,
              )}
            </Text>
            {step.settingsRestored && (
              <Text style={textStyle}>{strings.backup.doneSettings}</Text>
            )}
            <AppButton
              label={strings.importer.toLibrary}
              icon="train-variant"
              onPress={() => {
                router.replace('/library');
              }}
            />
          </>
        );
    }
  })();

  return (
    <ScreenFrame title={strings.backup.restoreTitle}>
      <ScrollView
        contentContainerStyle={{padding: spacing.md, gap: spacing.lg}}
      >
        {content}
      </ScrollView>
    </ScreenFrame>
  );
};

const styles = StyleSheet.create({
  busy: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  bold: {
    fontWeight: '700',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 2,
  },
  flex: {
    flex: 1,
  },
});
