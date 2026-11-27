import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { PasswordInput } from '@/components/PasswordInput';
import { ThemePickerRow } from '@/components/ThemePickerRow';
import { hashPassword } from '@/lib/crypto';
import { generateRecoveryCode, saveSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { COLORS, getTheme, ThemeId } from '@/lib/theme';
import { isValidPassword, isValidPin, PASSWORD_RULE_MSG, PIN_RULE_MSG } from '@/lib/validation';
import { Profile, SessionData } from '@/types/database';

interface SettingsScreenProps {
  session: SessionData;
  onSessionUpdate?: (updated: SessionData) => void;
  onLogout: () => void;
}

export function SettingsScreen({
  session,
  onSessionUpdate,
  onLogout,
}: SettingsScreenProps) {
  const theme = getTheme(session.userTheme);
  const [loading, setLoading] = useState(true);
  const [children, setChildren] = useState<Profile[]>([]);
  const [parents, setParents] = useState<Profile[]>([]);
  const [savingTheme, setSavingTheme] = useState(false);

  // Add Child form
  const [childName, setChildName] = useState('');
  const [childAge, setChildAge] = useState('7');
  const [childPin, setChildPin] = useState('');
  const [childTheme, setChildTheme] = useState<ThemeId>('lavender');
  const [savingChild, setSavingChild] = useState(false);

  // Add Co-Parent form
  const [coParentName, setCoParentName] = useState('');
  const [coParentEmail, setCoParentEmail] = useState('');
  const [coParentPassword, setCoParentPassword] = useState('');
  const [coParentPin, setCoParentPin] = useState('');
  const [savingParent, setSavingParent] = useState(false);

  // Edit Profile / PIN / Theme Modal
  const [editingProfile, setEditingProfile] = useState<Profile | null>(null);
  const [editName, setEditName] = useState('');
  const [editAge, setEditAge] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editPin, setEditPin] = useState('');
  const [editTheme, setEditTheme] = useState<ThemeId>('lavender');
  const [savingEdit, setSavingEdit] = useState(false);

  // Edit Family Name Modal
  const [familyModalOpen, setFamilyModalOpen] = useState(false);
  const [editFamilyName, setEditFamilyName] = useState(session.familyName);
  const [savingFamily, setSavingFamily] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState<string>('');
  const [regenBusy, setRegenBusy] = useState(false);

  // Delete Family Modal
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingFamily, setDeletingFamily] = useState(false);

  const loadProfiles = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data }, { data: famRow }] = await Promise.all([
        supabase
          .from('profiles')
          .select('*')
          .eq('family_id', session.familyId)
          .order('created_at', { ascending: true }),
        supabase
          .from('families')
          .select('recovery_code')
          .eq('id', session.familyId)
          .single(),
      ]);

      const all = (data as Profile[]) || [];
      setChildren(all.filter((p) => p.role === 'child'));
      setParents(all.filter((p) => p.role === 'parent'));

      if (famRow?.recovery_code) {
        setRecoveryCode(famRow.recovery_code);
      } else {
        const freshKey = generateRecoveryCode();
        const { error } = await supabase
          .from('families')
          .update({ recovery_code: freshKey })
          .eq('id', session.familyId);
        if (!error) setRecoveryCode(freshKey);
      }
    } finally {
      setLoading(false);
    }
  }, [session.familyId]);

  const handleRegenerateKey = () => {
    Alert.alert(
      'Generate New Backup Key?',
      'Your old Backup Recovery Key will stop working. Save the new key safely.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Regenerate',
          onPress: () => {
            void (async () => {
              setRegenBusy(true);
              const freshKey = generateRecoveryCode();
              const { error } = await supabase
                .from('families')
                .update({ recovery_code: freshKey, updated_at: new Date().toISOString() })
                .eq('id', session.familyId);
              setRegenBusy(false);
              if (error) Alert.alert('Error', error.message);
              else {
                setRecoveryCode(freshKey);
                Alert.alert('Updated 🔑', `New Backup Key: ${freshKey}`);
              }
            })();
          },
        },
      ]
    );
  };

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  const checkPinCollision = (pin: string, excludeId?: string) =>
    [...children, ...parents].some((p) => p.pin === pin && p.id !== excludeId);

  const handleMyThemeChange = async (newTheme: ThemeId) => {
    setSavingTheme(true);
    const { error } = await supabase
      .from('profiles')
      .update({ theme: newTheme, updated_at: new Date().toISOString() })
      .eq('id', session.userId);
    setSavingTheme(false);

    if (error) {
      Alert.alert('Theme Update Failed', error.message);
      return;
    }

    const updated = { ...session, userTheme: newTheme };
    await saveSession(updated);
    onSessionUpdate?.(updated);
    void loadProfiles();
  };

  const openEditModal = (profile: Profile) => {
    setEditingProfile(profile);
    setEditName(profile.name);
    setEditAge(profile.age ? String(profile.age) : '');
    setEditEmail(profile.email || '');
    setEditPassword('');
    setEditPin(profile.pin || '');
    setEditTheme((profile.theme as ThemeId) || 'lavender');
  };

  const handleSaveProfileEdit = async () => {
    if (!editingProfile) return;
    const trimmedName = editName.trim();
    if (!trimmedName) {
      Alert.alert('Invalid Name', 'Name cannot be empty.');
      return;
    }
    if (!isValidPin(editPin)) {
      Alert.alert('Invalid PIN', PIN_RULE_MSG);
      return;
    }
    if (checkPinCollision(editPin, editingProfile.id)) {
      Alert.alert('PIN Used', 'This PIN is already used by another family member.');
      return;
    }

    const payload: Record<string, any> = {
      name: trimmedName,
      pin: editPin,
      theme: editTheme,
      updated_at: new Date().toISOString(),
    };

    if (editingProfile.role === 'child') {
      const parsedAge = parseInt(editAge, 10);
      payload.age = !isNaN(parsedAge) && parsedAge >= 2 && parsedAge <= 18 ? parsedAge : null;
    } else {
      const emailTrim = editEmail.trim().toLowerCase();
      if (!emailTrim || !emailTrim.includes('@')) {
        Alert.alert('Invalid Email', 'Please enter a valid parent email.');
        return;
      }
      payload.email = emailTrim;
      if (editPassword.trim().length > 0) {
        if (!isValidPassword(editPassword.trim())) {
          Alert.alert('Weak Password', PASSWORD_RULE_MSG);
          return;
        }
        payload.password = await hashPassword(editPassword.trim());
      }
    }

    setSavingEdit(true);
    const { error } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', editingProfile.id);
    setSavingEdit(false);

    if (error) {
      Alert.alert('Update Failed', error.message);
      return;
    }

    if (editingProfile.id === session.userId) {
      const updatedSession = { ...session, userName: trimmedName, userTheme: editTheme };
      await saveSession(updatedSession);
      onSessionUpdate?.(updatedSession);
    }

    setEditingProfile(null);
    Alert.alert('Updated ✅', `${trimmedName}'s profile, PIN & theme updated!`);
    void loadProfiles();
  };

  const handleDeleteProfile = () => {
    if (!editingProfile) return;
    if (editingProfile.id === session.userId) {
      Alert.alert('Not Allowed', 'You cannot delete the currently signed-in parent.');
      return;
    }
    if (editingProfile.role === 'parent' && parents.length <= 1) {
      Alert.alert('Not Allowed', 'At least one parent profile must remain in the family.');
      return;
    }
    const target = editingProfile;
    const roleLabel = target.role === 'child' ? 'Child' : 'Co-Parent';
    Alert.alert(
      `Remove ${roleLabel}?`,
      `Delete "${target.name}" and their tasks, rewards & wallet history? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setSavingEdit(true);
              const { error } = await supabase.from('profiles').delete().eq('id', target.id);
              setSavingEdit(false);
              if (error) {
                Alert.alert('Delete Failed', error.message);
                return;
              }
              setEditingProfile(null);
              Alert.alert('Removed', `${target.name} has been removed from your family.`);
              void loadProfiles();
            })();
          },
        },
      ]
    );
  };

  const handleSaveFamilyName = async () => {
    const trimmed = editFamilyName.trim();
    if (!trimmed) {
      Alert.alert('Invalid Name', 'Family name cannot be empty.');
      return;
    }
    setSavingFamily(true);
    const { error } = await supabase
      .from('families')
      .update({ name: trimmed, updated_at: new Date().toISOString() })
      .eq('id', session.familyId);
    setSavingFamily(false);

    if (error) {
      Alert.alert('Error', error.message);
      return;
    }

    const updatedSession = { ...session, familyName: trimmed };
    await saveSession(updatedSession);
    onSessionUpdate?.(updatedSession);
    setFamilyModalOpen(false);
    Alert.alert('Updated ✅', `Family name updated to "${trimmed}".`);
  };

  const handleAddChild = async () => {
    if (!childName.trim() || !isValidPin(childPin)) {
      Alert.alert('Missing Fields', `Enter child name and ${PIN_RULE_MSG.toLowerCase()}`);
      return;
    }
    if (checkPinCollision(childPin)) {
      Alert.alert('PIN Used', 'Choose a PIN not already used in your family.');
      return;
    }
    setSavingChild(true);
    const { data: created, error } = await supabase
      .from('profiles')
      .insert({
        family_id: session.familyId,
        name: childName.trim(),
        role: 'child',
        pin: childPin,
        age: parseInt(childAge, 10) || 7,
        theme: childTheme,
      })
      .select()
      .single();

    setSavingChild(false);
    if (error) {
      Alert.alert('Error', error.message);
      return;
    }

    setChildName('');
    setChildPin('');
    setChildTheme('lavender');
    Alert.alert(
      'Child Added 🎉',
      `${created.name} can sign in with Family Code ${session.familyCode} & PIN ${childPin}.`
    );
    void loadProfiles();
  };

  const handleAddCoParent = async () => {
    const emailTrim = coParentEmail.trim().toLowerCase();
    if (!coParentName.trim() || !emailTrim.includes('@')) {
      Alert.alert('Invalid Details', 'Enter parent name and a valid email.');
      return;
    }
    if (!isValidPassword(coParentPassword)) {
      Alert.alert('Invalid Password', PASSWORD_RULE_MSG);
      return;
    }
    if (!isValidPin(coParentPin)) {
      Alert.alert('Invalid PIN', PIN_RULE_MSG);
      return;
    }
    if (checkPinCollision(coParentPin)) {
      Alert.alert('PIN Used', 'Choose a PIN not already used in your family.');
      return;
    }
    setSavingParent(true);
    const passwordHash = await hashPassword(coParentPassword);
    const { error } = await supabase.from('profiles').insert({
      family_id: session.familyId,
      name: coParentName.trim(),
      role: 'parent',
      email: emailTrim,
      password: passwordHash,
      pin: coParentPin,
      theme: 'lavender',
    });
    setSavingParent(false);

    if (error) {
      Alert.alert('Could Not Add Parent', error.message);
    } else {
      setCoParentName('');
      setCoParentEmail('');
      setCoParentPassword('');
      setCoParentPin('');
      Alert.alert(
        'Co-Parent Added ✅',
        'They can now sign in with Family Code + PIN or email & password!'
      );
      void loadProfiles();
    }
  };

  const handleDeleteFamily = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      Alert.alert('Type DELETE', 'Please type DELETE to permanently erase your family account.');
      return;
    }
    setDeletingFamily(true);
    const { error } = await supabase.from('families').delete().eq('id', session.familyId);
    setDeletingFamily(false);
    if (error) {
      Alert.alert('Delete Failed', error.message);
      return;
    }
    setDeleteModalOpen(false);
    onLogout();
  };

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      {/* Family Invite Card */}
      <View style={[styles.familyCard, { backgroundColor: theme.primary }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>FAMILY WORKSPACE</Text>
          <Text style={styles.familyName}>{session.familyName}</Text>
          <Text style={styles.codeLabel}>
            Invite Code: <Text style={styles.codeValue}>{session.familyCode}</Text>
          </Text>
        </View>
        <View style={{ gap: 6, alignItems: 'flex-end' }}>
          <Pressable
            onPress={() =>
              void Share.share({
                message: `Join ${session.familyName} on Task Champs! Family Code: ${session.familyCode}`,
              })
            }
            style={styles.shareBtn}
          >
            <Text style={[styles.shareText, { color: theme.primary }]}>Share 📤</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setEditFamilyName(session.familyName);
              setFamilyModalOpen(true);
            }}
            style={styles.editFamilyBtn}
          >
            <Text style={styles.editFamilyText}>Edit Name</Text>
          </Pressable>
        </View>
      </View>

      {/* Backup Recovery Key Card (For recovering forgotten PIN + Email + Password) */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>🔑 Backup Recovery Key</Text>
        <Text style={styles.mutedSmall}>
          Keep this secret key safe! If you ever forget your PIN, Email, and Password together, use this key on the Login screen to recover access.
        </Text>
        <View style={styles.keyBox}>
          <Text style={styles.keyCodeText}>
            {recoveryCode || 'Run SQL update to enable'}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            disabled={!recoveryCode}
            onPress={() =>
              void Share.share({
                message: `Task Champs Backup Recovery\nFamily: ${session.familyName}\nFamily Code: ${session.familyCode}\nBackup Key: ${recoveryCode}`,
              })
            }
            style={[styles.editPillBtn, { flex: 1, alignItems: 'center', backgroundColor: theme.primaryLight }]}
          >
            <Text style={[styles.editPillText, { color: theme.primary }]}>📤 Save / Share Key</Text>
          </Pressable>
          <Pressable
            disabled={regenBusy}
            onPress={handleRegenerateKey}
            style={[styles.editPillBtn, { flex: 1, alignItems: 'center', backgroundColor: '#F1F5F9' }]}
          >
            <Text style={[styles.editPillText, { color: COLORS.dark }]}>
              {regenBusy ? 'Updating...' : '🔄 New Key'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Parent Personal Theme Picker (7 Colors) */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>🎨 My App Theme ({theme.emoji} {theme.label})</Text>
        <Text style={styles.mutedSmall}>
          Har member apna theme rakhe! Tap any of the 7 colors for your profile:
        </Text>
        <ThemePickerRow
          selectedTheme={session.userTheme}
          disabled={savingTheme}
          onSelect={(t) => void handleMyThemeChange(t)}
        />
      </View>

      {/* Children Section */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>👧 Children Profiles ({children.length})</Text>
        {loading ? (
          <ActivityIndicator color={theme.primary} />
        ) : (
          children.map((c) => {
            const cTheme = getTheme(c.theme);
            return (
              <View key={c.id} style={styles.profileRow}>
                <View style={[styles.avatarCircle, { backgroundColor: cTheme.primary }]}>
                  <Text style={styles.avatarLetter}>{c.name.charAt(0)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.profileName}>
                    {c.name} {c.age ? `(Age ${c.age})` : ''}
                  </Text>
                  <Text style={styles.mutedSmall}>
                    PIN: {c.pin} • {cTheme.emoji} {cTheme.label}
                  </Text>
                </View>
                <Pressable
                  onPress={() => openEditModal(c)}
                  style={[styles.editPillBtn, { backgroundColor: theme.primaryLight }]}
                >
                  <Text style={[styles.editPillText, { color: theme.primary }]}>
                    ✏️ Edit
                  </Text>
                </Pressable>
              </View>
            );
          })
        )}

        <Text style={[styles.subHeader, { color: theme.primary }]}>Add New Child</Text>
        <TextInput
          value={childName}
          onChangeText={setChildName}
          placeholder="Child Name"
          style={styles.input}
        />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TextInput
            value={childAge}
            onChangeText={(v) => setChildAge(v.replace(/\D/g, ''))}
            keyboardType="number-pad"
            placeholder="Age"
            style={[styles.input, { flex: 1 }]}
          />
          <TextInput
            value={childPin}
            onChangeText={(v) => setChildPin(v.replace(/\D/g, ''))}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="4-digit PIN"
            style={[styles.input, { flex: 2 }]}
          />
        </View>
        <ThemePickerRow selectedTheme={childTheme} onSelect={setChildTheme} />
        <Pressable
          disabled={savingChild}
          onPress={() => void handleAddChild()}
          style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
        >
          <Text style={styles.primaryBtnText}>
            {savingChild ? 'Adding...' : '+ Add Child Profile'}
          </Text>
        </Pressable>
      </View>

      {/* Parents Section */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>🛡️ Parents / Guardians ({parents.length})</Text>
        {parents.map((p) => {
          const isMe = p.id === session.userId;
          const pTheme = getTheme(p.theme);
          return (
            <View key={p.id} style={styles.profileRow}>
              <View style={[styles.avatarCircle, { backgroundColor: pTheme.primary }]}>
                <Text style={styles.avatarLetter}>{p.name.charAt(0)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.profileName}>
                  {p.name} {isMe ? '(You)' : ''}
                </Text>
                <Text style={styles.mutedSmall} numberOfLines={1}>
                  {p.email || 'No email'} • PIN: {p.pin || '----'} • {pTheme.emoji}
                </Text>
              </View>
              <Pressable
                onPress={() => openEditModal(p)}
                style={[styles.editPillBtn, { backgroundColor: theme.primaryLight }]}
              >
                <Text style={[styles.editPillText, { color: theme.primary }]}>✏️ Edit</Text>
              </Pressable>
            </View>
          );
        })}

        <Text style={[styles.subHeader, { color: theme.primary }]}>
          Add Co-Parent (Mom / Dad)
        </Text>
        <TextInput
          value={coParentName}
          onChangeText={setCoParentName}
          placeholder="Parent Name"
          style={styles.input}
        />
        <TextInput
          value={coParentEmail}
          onChangeText={setCoParentEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="Email address"
          style={styles.input}
        />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <PasswordInput
            value={coParentPassword}
            onChangeText={setCoParentPassword}
            placeholder="8+ Alphanumeric"
            containerStyle={{ flex: 1 }}
          />
          <TextInput
            value={coParentPin}
            onChangeText={(v) => setCoParentPin(v.replace(/\D/g, ''))}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="4-digit PIN"
            style={[styles.input, { flex: 1 }]}
          />
        </View>
        <Pressable
          disabled={savingParent}
          onPress={() => void handleAddCoParent()}
          style={[styles.primaryBtn, { backgroundColor: COLORS.dark }]}
        >
          <Text style={styles.primaryBtnText}>
            {savingParent ? 'Adding...' : '+ Add Co-Parent'}
          </Text>
        </Pressable>
      </View>

      {/* Logout & Delete Account */}
      <Pressable onPress={onLogout} style={styles.logoutBtn}>
        <Text style={styles.logoutText}>Sign Out ({session.userName})</Text>
      </Pressable>
      <Pressable
        onPress={() => {
          setDeleteConfirmText('');
          setDeleteModalOpen(true);
        }}
        style={styles.deleteAccountBtn}
      >
        <Text style={styles.deleteAccountText}>🗑️ Delete Family Account</Text>
      </Pressable>

      {/* Edit Profile, PIN & Theme Modal */}
      <Modal visible={editingProfile !== null} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>
                {editingProfile?.role === 'child'
                  ? `👧 Edit ${editingProfile.name}'s Profile`
                  : `🛡️ Edit ${editingProfile?.name}'s Profile`}
              </Text>

              <Text style={styles.modalLabel}>DISPLAY NAME *</Text>
              <TextInput
                value={editName}
                onChangeText={setEditName}
                placeholder="Name"
                style={styles.input}
              />

              {editingProfile?.role === 'child' ? (
                <>
                  <Text style={styles.modalLabel}>AGE (YEARS)</Text>
                  <TextInput
                    value={editAge}
                    onChangeText={(v) => setEditAge(v.replace(/\D/g, ''))}
                    keyboardType="number-pad"
                    maxLength={2}
                    placeholder="e.g. 7"
                    style={styles.input}
                  />
                </>
              ) : (
                <>
                  <Text style={styles.modalLabel}>EMAIL *</Text>
                  <TextInput
                    value={editEmail}
                    onChangeText={setEditEmail}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    placeholder="parent@email.com"
                    style={styles.input}
                  />
                  <Text style={styles.modalLabel}>
                    NEW PASSWORD (8+ ALPHANUMERIC, OPTIONAL)
                  </Text>
                  <PasswordInput
                    value={editPassword}
                    onChangeText={setEditPassword}
                    placeholder="Min 8 letters & numbers"
                  />
                </>
              )}

              <Text style={styles.modalLabel}>LOGIN PIN (4 DIGITS) *</Text>
              <TextInput
                value={editPin}
                onChangeText={(v) => setEditPin(v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                maxLength={4}
                placeholder="4-digit PIN"
                style={styles.input}
              />

              <Text style={styles.modalLabel}>MEMBER THEME (7 COLORS)</Text>
              <ThemePickerRow selectedTheme={editTheme} onSelect={setEditTheme} />

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                <Pressable
                  onPress={() => setEditingProfile(null)}
                  style={[styles.modalBtn, { backgroundColor: theme.primaryLight }]}
                >
                  <Text style={{ color: theme.primary, fontWeight: '800' }}>Cancel</Text>
                </Pressable>
                <Pressable
                  disabled={savingEdit}
                  onPress={() => void handleSaveProfileEdit()}
                  style={[styles.modalBtn, { backgroundColor: theme.primary }]}
                >
                  <Text style={{ color: '#fff', fontWeight: '800' }}>
                    {savingEdit ? 'Saving...' : 'Save Changes ✅'}
                  </Text>
                </Pressable>
              </View>
              {editingProfile && editingProfile.id !== session.userId ? (
                <Pressable
                  disabled={savingEdit}
                  onPress={handleDeleteProfile}
                  style={styles.deleteProfileBtn}
                >
                  <Text style={styles.logoutText}>
                    🗑️ Delete {editingProfile.role === 'child' ? 'Child' : 'Co-Parent'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Edit Family Name Modal */}
      <Modal visible={familyModalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>🏡 Rename Family Workspace</Text>
            <TextInput
              value={editFamilyName}
              onChangeText={setEditFamilyName}
              placeholder="Family Name"
              style={styles.input}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => setFamilyModalOpen(false)}
                style={[styles.modalBtn, { backgroundColor: theme.primaryLight }]}
              >
                <Text style={{ color: theme.primary, fontWeight: '800' }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={savingFamily}
                onPress={() => void handleSaveFamilyName()}
                style={[styles.modalBtn, { backgroundColor: theme.primary }]}
              >
                <Text style={{ color: '#fff', fontWeight: '800' }}>
                  {savingFamily ? 'Saving...' : 'Save'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete Family Account Modal */}
      <Modal visible={deleteModalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>⚠️ Delete Family Account</Text>
            <Text style={styles.mutedSmall}>
              This permanently erases "{session.familyName}", all parent & child profiles, tasks, rewards, and wallet transactions. Type DELETE to confirm.
            </Text>
            <TextInput
              value={deleteConfirmText}
              onChangeText={setDeleteConfirmText}
              autoCapitalize="characters"
              placeholder="Type DELETE"
              style={styles.input}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => setDeleteModalOpen(false)}
                style={[styles.modalBtn, { backgroundColor: theme.primaryLight }]}
              >
                <Text style={{ color: theme.primary, fontWeight: '800' }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={deletingFamily}
                onPress={() => void handleDeleteFamily()}
                style={[styles.modalBtn, { backgroundColor: COLORS.danger }]}
              >
                <Text style={{ color: '#fff', fontWeight: '800' }}>
                  {deletingFamily ? 'Deleting...' : 'Delete Forever'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: '#F8FAFC' },
  container: { padding: 16, gap: 14, paddingBottom: 36 },
  familyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 24,
    padding: 18,
    gap: 12,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    color: 'rgba(255,255,255,0.8)',
    letterSpacing: 1.2,
  },
  familyName: { fontSize: 20, fontWeight: '800', color: '#fff', marginTop: 2 },
  codeLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.9)',
    marginTop: 4,
  },
  codeValue: { fontWeight: '900', letterSpacing: 1.5, color: '#fff' },
  shareBtn: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  shareText: { fontSize: 12, fontWeight: '800' },
  editFamilyBtn: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  editFamilyText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.dark },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.cardSoft,
    padding: 10,
    borderRadius: 14,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: { color: '#fff', fontSize: 16, fontWeight: '800' },
  profileName: { fontSize: 14, fontWeight: '800', color: COLORS.dark },
  mutedSmall: { fontSize: 12, fontWeight: '600', color: COLORS.muted },
  editPillBtn: {
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  editPillText: { fontSize: 11, fontWeight: '800' },
  subHeader: { fontSize: 12, fontWeight: '800', marginTop: 6 },
  input: {
    backgroundColor: COLORS.cardSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.dark,
  },
  primaryBtn: {
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  logoutBtn: {
    backgroundColor: COLORS.dangerBg,
    borderColor: '#FBCFE8',
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  logoutText: { color: COLORS.danger, fontSize: 14, fontWeight: '800' },
  deleteAccountBtn: {
    borderColor: '#FECDD3',
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 12,
    alignItems: 'center',
    backgroundColor: '#fff',
  },
  deleteAccountText: { color: COLORS.danger, fontSize: 13, fontWeight: '800' },
  deleteProfileBtn: {
    backgroundColor: COLORS.dangerBg,
    borderRadius: 14,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 2,
  },
  keyBox: {
    backgroundColor: COLORS.cardSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  keyCodeText: {
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 2,
    color: COLORS.dark,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 18,
  },
  modalScroll: { flexGrow: 1, justifyContent: 'center' },
  modalCard: { backgroundColor: '#fff', borderRadius: 24, padding: 18, gap: 10 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.dark },
  modalLabel: { fontSize: 10, fontWeight: '800', color: COLORS.muted },
  modalBtn: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
});
