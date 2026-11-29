import {ReactNode, useEffect, useState} from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  DEFAULT_LINK_SETTINGS,
  LINK_LIMITS,
  LinkSettings,
  MAX_DRIVER_NAME_LENGTH,
} from '../../driverLink/linkSettings';
import {linkStatusLines} from '../../driverLink/linkStatusText';
import {useLinkStore} from '../../store/linkStore';
import {useSettingsStore} from '../../store/settingsStore';
import {strings} from '../../strings';
import {useTheme} from '../../theme';
import {AppButton} from '../components/AppButton';
import {Icon} from '../components/Icon';
import {ScreenFrame} from '../components/ScreenFrame';

type AdvancedKey = keyof typeof strings.controlStation.advanced;
const ADVANCED_KEYS: AdvancedKey[] = [
  'helloIntervalS',
  'staleAfterS',
  'retryMinS',
  'retryMaxS',
  'stateRatePerS',
];

type ShareKey = 'shareLocoInfo' | 'shareLocoState' | 'shareFunctions';
const SHARE_KEYS: {
  key: ShareKey;
  text: 'locoInfo' | 'locoState' | 'functions';
}[] = [
  {key: 'shareLocoInfo', text: 'locoInfo'},
  {key: 'shareLocoState', text: 'locoState'},
  {key: 'shareFunctions', text: 'functions'},
];

const wholeNumber = (text: string): number =>
  /^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN;

const inRange = (value: number, key: keyof typeof LINK_LIMITS): boolean =>
  Number.isInteger(value) &&
  value >= LINK_LIMITS[key].min &&
  value <= LINK_LIMITS[key].max;

// Settings → Control station: the driver link to Lever (docs/driver-link.md
// section 11). Off by default; no socket is opened until it is on and an IP
// address is saved.
export const ControlStationScreen = () => {
  const {colors, spacing, radii, fontSizes, minTouchTarget} = useTheme();
  const link = useSettingsStore((state) => state.link);
  const deviceId = useSettingsStore((state) => state.deviceId);
  const update = useSettingsStore((state) => state.update);
  const status = useLinkStore((state) => state.status);
  const text = strings.controlStation;

  // The status line shows ages in seconds: refresh it while shown.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);

  // Typed values, saved together with Save.
  const [host, setHost] = useState(link.host);
  const [portText, setPortText] = useState(String(link.port));
  const [driverName, setDriverName] = useState(link.driverName);
  const [advanced, setAdvanced] = useState<Record<AdvancedKey, string>>(
    () =>
      Object.fromEntries(
        ADVANCED_KEYS.map((key) => [key, String(link[key])]),
      ) as Record<AdvancedKey, string>,
  );
  const [showAdvanced, setShowAdvanced] = useState(false);

  const port = wholeNumber(portText);
  const portValid = inRange(port, 'port');
  const advancedValues = Object.fromEntries(
    ADVANCED_KEYS.map((key) => [key, wholeNumber(advanced[key])]),
  ) as Record<AdvancedKey, number>;
  const advancedValid = ADVANCED_KEYS.every((key) =>
    inRange(advancedValues[key], key),
  );
  const dirty =
    host.trim() !== link.host ||
    port !== link.port ||
    driverName.trim() !== link.driverName ||
    ADVANCED_KEYS.some((key) => advancedValues[key] !== link[key]);

  const setLink = (changes: Partial<LinkSettings>) => {
    update({link: {...useSettingsStore.getState().link, ...changes}});
  };

  const save = () => {
    setLink({
      host: host.trim(),
      port,
      driverName: driverName.trim().slice(0, MAX_DRIVER_NAME_LENGTH),
      ...advancedValues,
      retryMaxS: Math.max(advancedValues.retryMaxS, advancedValues.retryMinS),
    });
  };

  const textStyle = {color: colors.textPrimary, fontSize: fontSizes.body};
  const secondaryStyle = {
    color: colors.textSecondary,
    fontSize: fontSizes.small,
  };
  const problemStyle = {
    color: colors.statusShortCircuit,
    fontSize: fontSizes.small,
  };
  const inputStyle = [
    styles.input,
    {
      minHeight: minTouchTarget,
      color: colors.textPrimary,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      borderRadius: radii.sm,
      paddingHorizontal: spacing.md,
      fontSize: fontSizes.body,
    },
  ];

  const section = (title: string, children: ReactNode) => (
    <View style={{gap: spacing.sm}}>
      <Text
        accessibilityRole="header"
        style={{
          color: colors.textSecondary,
          fontSize: fontSizes.large,
          fontWeight: '700',
        }}
      >
        {title}
      </Text>
      {children}
    </View>
  );

  const switchRow = (
    title: string,
    detail: string | undefined,
    value: boolean,
    onChange: (value: boolean) => void,
  ) => (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{checked: value}}
      accessibilityLabel={title}
      accessibilityHint={detail}
      onPress={() => {
        onChange(!value);
      }}
      style={[styles.row, {minHeight: minTouchTarget, gap: spacing.md}]}
    >
      <View style={styles.flex}>
        <Text style={textStyle}>{title}</Text>
        {detail !== undefined && <Text style={secondaryStyle}>{detail}</Text>}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </Pressable>
  );

  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: {
      numeric?: boolean;
      maxLength?: number;
      problem?: string;
      hint?: string;
    } = {},
  ) => (
    <View style={{gap: spacing.xs}}>
      <Text style={textStyle}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[
          inputStyle,
          options.problem !== undefined && {
            borderColor: colors.statusShortCircuit,
          },
        ]}
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={options.numeric ? 'number-pad' : 'default'}
        maxLength={options.maxLength}
      />
      {options.problem !== undefined ? (
        <Text accessibilityLiveRegion="polite" style={problemStyle}>
          {options.problem}
        </Text>
      ) : (
        options.hint !== undefined && (
          <Text style={secondaryStyle}>{options.hint}</Text>
        )
      )}
    </View>
  );

  const statusLines = linkStatusLines(status, {link, deviceId}, now, text);
  const statusIcon =
    status.state === 'connected'
      ? 'lan-connect'
      : link.enabled
        ? 'lan-pending'
        : 'lan-disconnect';

  return (
    <ScreenFrame title={text.title}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{padding: spacing.md, gap: spacing.xl}}
      >
        <Text style={secondaryStyle}>{text.intro}</Text>

        <View
          accessible
          accessibilityLiveRegion="polite"
          style={[
            styles.status,
            {
              gap: spacing.sm,
              padding: spacing.sm,
              borderRadius: radii.md,
              borderColor: colors.border,
              backgroundColor: colors.surface,
            },
          ]}
        >
          <Icon
            name={statusIcon}
            size={fontSizes.title}
            color={colors.textSecondary}
          />
          <View style={styles.flex}>
            <Text style={secondaryStyle}>{text.status}</Text>
            {statusLines.map((line, index) => (
              <Text
                key={line}
                style={index === 0 ? [textStyle, styles.bold] : secondaryStyle}
              >
                {line}
              </Text>
            ))}
          </View>
        </View>

        {section(
          text.title,
          <>
            {switchRow(text.enabled, text.enabledDetail, link.enabled, (on) => {
              setLink({enabled: on});
            })}
            {field(text.host, host, setHost, {
              problem:
                link.enabled && host.trim() === ''
                  ? text.invalidHost
                  : undefined,
            })}
            {field(text.port, portText, setPortText, {
              numeric: true,
              maxLength: 5,
              problem: portValid ? undefined : text.invalidPort,
            })}
            {field(text.driverName, driverName, setDriverName, {
              maxLength: MAX_DRIVER_NAME_LENGTH,
              hint: text.driverNameHint,
            })}
            <AppButton
              label={text.save}
              icon="check"
              disabled={!dirty || !portValid || !advancedValid}
              onPress={save}
            />
          </>,
        )}

        {section(
          text.shareSection,
          <>
            {SHARE_KEYS.map(({key, text: shareText}) => (
              <View key={key}>
                {switchRow(
                  text.share[shareText].title,
                  text.share[shareText].detail,
                  link[key],
                  (on) => {
                    setLink({[key]: on});
                  },
                )}
              </View>
            ))}
            {switchRow(
              text.rememberLines.title,
              text.rememberLines.detail,
              link.rememberLines,
              (on) => {
                setLink({rememberLines: on});
              },
            )}
          </>,
        )}

        {section(
          text.advancedSection,
          <>
            <AppButton
              label={text.advancedSection}
              icon={showAdvanced ? 'chevron-up' : 'chevron-down'}
              variant="outline"
              onPress={() => {
                setShowAdvanced(!showAdvanced);
              }}
            />
            {showAdvanced && (
              <>
                {ADVANCED_KEYS.map((key) => (
                  <View key={key}>
                    {field(
                      text.advanced[key],
                      advanced[key],
                      (value) => {
                        setAdvanced({...advanced, [key]: value});
                      },
                      {
                        numeric: true,
                        maxLength: 3,
                        problem: inRange(advancedValues[key], key)
                          ? undefined
                          : text.invalidNumber(
                              LINK_LIMITS[key].min,
                              LINK_LIMITS[key].max,
                            ),
                      },
                    )}
                  </View>
                ))}
                <AppButton
                  label={text.restoreDefaults}
                  variant="outline"
                  onPress={() => {
                    setAdvanced(
                      Object.fromEntries(
                        ADVANCED_KEYS.map((key) => [
                          key,
                          String(DEFAULT_LINK_SETTINGS[key]),
                        ]),
                      ) as Record<AdvancedKey, string>,
                    );
                  }}
                />
                <Text style={secondaryStyle}>
                  {text.deviceId}:{' '}
                  {deviceId === '' ? text.noDeviceId : deviceId}
                </Text>
              </>
            )}
          </>,
        )}
      </ScrollView>
    </ScreenFrame>
  );
};

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flex: {
    flex: 1,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
  },
  bold: {
    fontWeight: '700',
  },
});
