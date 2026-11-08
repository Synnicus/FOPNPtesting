import { useEffect, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { useApp } from '@/context/AppContext';
import { useColors } from '@/hooks/useColors';
import { Text, TouchableOpacity, View } from 'react-native';

export default function CampaignSaveWarning() {
  const colors = useColors();
  const {
    campaignSaveError,
    campaignSaveSucceeded,
    campaignSaveSuccessId,
    campaignSaveRetrying,
    retryCampaignSave,
  } = useApp();
  const [successDismissed, setSuccessDismissed] = useState(false);

  useEffect(() => {
    if (!campaignSaveSucceeded) {
      setSuccessDismissed(false);
      return;
    }
    setSuccessDismissed(false);
    const timeout = setTimeout(() => setSuccessDismissed(true), 2500);
    return () => clearTimeout(timeout);
  }, [campaignSaveSucceeded, campaignSaveSuccessId]);

  if (!campaignSaveError && campaignSaveSucceeded && !successDismissed) {
    return (
      <View
        accessibilityLiveRegion="polite"
        testID="campaign-save-success"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 16,
          paddingVertical: 10,
          backgroundColor: colors.success + '18',
          borderBottomWidth: 1,
          borderBottomColor: colors.success,
        }}
      >
        <Feather name="check-circle" size={18} color={colors.success} />
        <Text style={{ flex: 1, color: colors.success, fontFamily: 'Inter_500Medium', fontSize: 12 }}>
          Campaign changes saved.
        </Text>
      </View>
    );
  }

  if (!campaignSaveError) return null;

  return (
    <View
      accessibilityRole="alert"
      testID="campaign-save-warning"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 16,
        paddingVertical: 10,
        backgroundColor: colors.destructive + '18',
        borderBottomWidth: 1,
        borderBottomColor: colors.destructive,
      }}
    >
      <Feather name="alert-circle" size={18} color={colors.destructive} />
      <Text style={{ flex: 1, color: colors.destructive, fontFamily: 'Inter_500Medium', fontSize: 12 }}>
        Campaign changes could not be saved and may be lost if you close the app.
      </Text>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={campaignSaveRetrying ? 'Retrying campaign save' : 'Retry campaign save'}
        disabled={campaignSaveRetrying}
        onPress={() => void retryCampaignSave()}
        style={{
          paddingHorizontal: 10,
          paddingVertical: 7,
          borderRadius: colors.radius,
          backgroundColor: colors.destructive,
          opacity: campaignSaveRetrying ? 0.6 : 1,
        }}
      >
        <Text style={{ color: colors.destructiveForeground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
          {campaignSaveRetrying ? 'RETRYING…' : 'RETRY'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}
