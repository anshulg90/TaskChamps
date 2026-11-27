import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { PasswordInput } from '@/components/PasswordInput';
import { hashPassword, verifyPassword } from '@/lib/crypto';
import { supabase } from '@/lib/supabase';
import {
  generateFamilyCode,
  generateRecoveryCode,
  getSavedFamilyCode,
  saveSession,
} from '@/lib/session';
import { COLORS } from '@/lib/theme';
import { isValidPassword, isValidPin, PASSWORD_RULE_MSG, PIN_RULE_MSG } from '@/lib/validation';
import { SessionData } from '@/types/database';

interface AuthScreenProps {
  onLoginSuccess: (session: SessionData) => void;
}

export function AuthScreen({ onLoginSuccess }: AuthScreenProps) {
  const [authMode, setAuthMode] = useState<'child' | 'parent' | 'signup'>('child');
  const [parentMethod, setParentMethod] = useState<'password' | 'pin'>('pin');

  const [familyCode, setFamilyCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');

  // Create Family fields
  const [newFamilyName, setNewFamilyName] = useState('');
  const [parentName, setParentName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupPin, setSignupPin] = useState('');
  const [firstChildName, setFirstChildName] = useState('');
  const [firstChildPin, setFirstChildPin] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockSecondsLeft, setLockSecondsLeft] = useState(0);

  // Parent Account Recovery Modal
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryTab, setRecoveryTab] = useState<'backup' | 'password' | 'pin'>('backup');
  const [recCode, setRecCode] = useState('');
  const [recEmail, setRecEmail] = useState('');
  const [recSecret, setRecSecret] = useState(''); // Backup key OR current PIN OR current password
  const [recNewPassword, setRecNewPassword] = useState('');
  const [recNewPin, setRecNewPin] = useState('');
  const [recBusy, setRecBusy] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);

  useEffect(() => {
    void getSavedFamilyCode().then((c) => setFamilyCode(c));
  }, []);

  useEffect(() => {
    if (lockSecondsLeft <= 0) return;
    const timer = setTimeout(() => setLockSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [lockSecondsLeft]);

  const recordFailedAttempt = (baseMsg: string) => {
    const next = failedAttempts + 1;
    if (next >= 5) {
      setFailedAttempts(0);
      setLockSecondsLeft(30);
      setErrorMsg('Too many failed attempts. Please wait 30 seconds.');
    } else {
      setFailedAttempts(next);
      setErrorMsg(`${baseMsg} (${5 - next} attempts left)`);
    }
  };

  const resolveFamily = async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return { fam: null, dbError: null as string | null };
    const { data, error } = await supabase
      .from('families')
      .select('*')
      .eq('family_code', clean)
      .limit(1);
    if (error) return { fam: null, dbError: error.message };
    if (!data || data.length === 0) return { fam: null, dbError: null };
    return { fam: data[0], dbError: null };
  };

  const completeLogin = async (session: SessionData) => {
    setFailedAttempts(0);
    setLockSecondsLeft(0);
    await saveSession(session);
    onLoginSuccess(session);
  };

  const handlePinLogin = async () => {
    if (lockSecondsLeft > 0) {
      setErrorMsg(`Login locked for ${lockSecondsLeft}s. Please wait.`);
      return;
    }
    if (!familyCode.trim()) {
      setErrorMsg('Please enter your Family Code.');
      return;
    }
    if (pin.length < 4) {
      setErrorMsg('Please enter your 4-digit PIN.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const { fam, dbError } = await resolveFamily(familyCode);
      if (dbError) {
        setErrorMsg(`Database error: ${dbError}`);
        return;
      }
      if (!fam) {
        recordFailedAttempt('Family Code not found!');
        return;
      }

      const targetRole = authMode === 'child' ? 'child' : 'parent';
      const { data: profiles, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('family_id', fam.id)
        .eq('role', targetRole)
        .eq('pin', pin)
        .limit(1);

      if (error) {
        setErrorMsg(`Database error: ${error.message}`);
        return;
      }
      if (!profiles || profiles.length === 0) {
        recordFailedAttempt(
          targetRole === 'child'
            ? 'Wrong PIN for this family.'
            : 'Incorrect Parent PIN for this family.'
        );
        setPin('');
        return;
      }

      const prof = profiles[0];
      await completeLogin({
        role: targetRole,
        userId: prof.id,
        userName: prof.name,
        familyId: fam.id,
        familyName: fam.name,
        familyCode: fam.family_code,
        userTheme: prof.theme || 'lavender',
      });
    } catch {
      setErrorMsg('Connection error. Please check your internet.');
    } finally {
      setLoading(false);
    }
  };

  const handleParentPasswordLogin = async () => {
    if (lockSecondsLeft > 0) {
      setErrorMsg(`Login locked for ${lockSecondsLeft}s. Please wait.`);
      return;
    }
    if (!email.trim() || !password) {
      setErrorMsg('Please enter email and password.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data: profiles, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('role', 'parent')
        .ilike('email', email.trim())
        .limit(1);

      if (error) {
        setErrorMsg(`Database error: ${error.message}`);
        return;
      }
      if (!profiles || profiles.length === 0) {
        recordFailedAttempt('Parent email not found.');
        return;
      }

      const parent = profiles[0];
      const pwdCheck = await verifyPassword(password, parent.password);
      if (!pwdCheck.ok) {
        recordFailedAttempt('Incorrect password.');
        return;
      }
      if (pwdCheck.needsUpgrade) {
        const hashed = await hashPassword(password);
        await supabase.from('profiles').update({ password: hashed }).eq('id', parent.id);
      }

      const { data: famList } = await supabase
        .from('families')
        .select('*')
        .eq('id', parent.family_id)
        .limit(1);

      const fam = famList?.[0];
      if (!fam) {
        setErrorMsg('Family not found for this account.');
        return;
      }

      await completeLogin({
        role: 'parent',
        userId: parent.id,
        userName: parent.name,
        familyId: fam.id,
        familyName: fam.name,
        familyCode: fam.family_code,
        userTheme: parent.theme || 'lavender',
      });
    } catch {
      setErrorMsg('Unable to sign in right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateFamily = async () => {
    setErrorMsg(null);
    const famTrim = newFamilyName.trim();
    const pTrim = parentName.trim();
    const eTrim = signupEmail.trim().toLowerCase();

    if (!famTrim || !pTrim || !eTrim) {
      setErrorMsg('Please fill Family Name, Parent Name, and Email.');
      return;
    }
    if (!isValidPassword(signupPassword)) {
      setErrorMsg(PASSWORD_RULE_MSG);
      return;
    }
    if (!isValidPin(signupPin)) {
      setErrorMsg(`Parent ${PIN_RULE_MSG}`);
      return;
    }
    if (firstChildName.trim() && !isValidPin(firstChildPin)) {
      setErrorMsg(`Child ${PIN_RULE_MSG}`);
      return;
    }
    if (firstChildName.trim() && firstChildPin === signupPin) {
      setErrorMsg('Parent PIN and Child PIN cannot be identical.');
      return;
    }

    setLoading(true);
    try {
      const { data: dup } = await supabase
        .from('profiles')
        .select('id')
        .ilike('email', eTrim)
        .limit(1);
      if (dup && dup.length > 0) {
        setErrorMsg('Email already registered. Please sign in as Parent.');
        return;
      }

      let code = generateFamilyCode(famTrim);
      const { data: codeHit } = await supabase
        .from('families')
        .select('id')
        .eq('family_code', code)
        .limit(1);
      if (codeHit && codeHit.length > 0) {
        code = `${code}${Math.floor(10 + Math.random() * 89)}`;
      }

      const recoveryCode = generateRecoveryCode();
      const { data: createdFamily, error: famErr } = await supabase
        .from('families')
        .insert({ name: famTrim, family_code: code, recovery_code: recoveryCode })
        .select()
        .single();

      if (famErr || !createdFamily) {
        setErrorMsg(famErr?.message || 'Could not create family.');
        return;
      }

      const hashedSignupPassword = await hashPassword(signupPassword);
      const { data: createdParent, error: pErr } = await supabase
        .from('profiles')
        .insert({
          family_id: createdFamily.id,
          name: pTrim,
          role: 'parent',
          email: eTrim,
          password: hashedSignupPassword,
          pin: signupPin,
        })
        .select()
        .single();

      if (pErr || !createdParent) {
        setErrorMsg(pErr?.message || 'Could not create parent profile.');
        return;
      }

      if (firstChildName.trim()) {
        await supabase.from('profiles').insert({
          family_id: createdFamily.id,
          name: firstChildName.trim(),
          role: 'child',
          pin: firstChildPin,
          age: 7,
        });
      }

      await supabase.from('tasks').insert([
        {
          family_id: createdFamily.id,
          name: 'Brush Teeth Morning & Night',
          reward_amount: 1,
          sort_order: 1,
          icon: 'brush',
          is_active: true,
        },
        {
          family_id: createdFamily.id,
          name: 'Finish Homework on Time',
          reward_amount: 2,
          sort_order: 2,
          icon: 'book',
          is_active: true,
        },
        {
          family_id: createdFamily.id,
          name: 'Clean Toys & Room',
          reward_amount: 1,
          sort_order: 3,
          icon: 'clean',
          is_active: true,
        },
      ]);

      Alert.alert(
        '🎉 Family Workspace Created!',
        `Family Code: ${createdFamily.family_code}\nBackup Recovery Key: ${recoveryCode}\n\nSave this Backup Key (also in Family settings) to recover your account if you ever forget both PIN and Password.`
      );

      await completeLogin({
        role: 'parent',
        userId: createdParent.id,
        userName: createdParent.name,
        familyId: createdFamily.id,
        familyName: createdFamily.name,
        familyCode: createdFamily.family_code,
        userTheme: createdParent.theme || 'lavender',
      });
    } catch {
      setErrorMsg('Failed to create family workspace.');
    } finally {
      setLoading(false);
    }
  };

  const openRecoveryModal = () => {
    setRecError(null);
    setRecCode(familyCode);
    setRecEmail(email);
    setRecSecret('');
    setRecNewPassword('');
    setRecNewPin('');
    setRecoveryOpen(true);
  };

  const handleRecoverAccount = async () => {
    setRecError(null);
    if (lockSecondsLeft > 0) {
      setRecError(`Locked for ${lockSecondsLeft}s due to failed attempts.`);
      return;
    }

    setRecBusy(true);
    try {
      if (recoveryTab === 'backup') {
        const cleanCode = recCode.trim().toUpperCase();
        const cleanKey = recSecret.trim().toUpperCase();
        if (!cleanCode || !cleanKey) {
          setRecError('Enter Family Code and Backup Recovery Key.');
          return;
        }
        if (!isValidPassword(recNewPassword)) {
          setRecError(PASSWORD_RULE_MSG);
          return;
        }
        if (!isValidPin(recNewPin)) {
          setRecError(PIN_RULE_MSG);
          return;
        }

        const { fam, dbError } = await resolveFamily(cleanCode);
        if (dbError) {
          setRecError(dbError);
          return;
        }
        if (!fam || !fam.recovery_code || fam.recovery_code.toUpperCase() !== cleanKey) {
          recordFailedAttempt('Invalid Family Code or Backup Recovery Key.');
          setRecError('Invalid Family Code or Backup Recovery Key.');
          return;
        }

        const { data: allMembers } = await supabase
          .from('profiles')
          .select('*')
          .eq('family_id', fam.id)
          .order('created_at', { ascending: true });

        const targetParent =
          (allMembers || []).find(
            (m: any) =>
              m.role === 'parent' &&
              (!recEmail.trim() ||
                (m.email || '').toLowerCase() === recEmail.trim().toLowerCase())
          ) || (allMembers || []).find((m: any) => m.role === 'parent');

        if (!targetParent) {
          setRecError('No parent profile matched in this family.');
          return;
        }

        const pinTaken = (allMembers || []).some(
          (m: any) => m.pin === recNewPin && m.id !== targetParent.id
        );
        if (pinTaken) {
          setRecError('That 4-digit PIN is already used by another family member.');
          return;
        }

        const hashedRecPwd = await hashPassword(recNewPassword);
        const updatePayload: Record<string, any> = {
          password: hashedRecPwd,
          pin: recNewPin,
          updated_at: new Date().toISOString(),
        };
        if (recEmail.trim() && recEmail.includes('@')) {
          updatePayload.email = recEmail.trim().toLowerCase();
        }

        const { error: updErr } = await supabase
          .from('profiles')
          .update(updatePayload)
          .eq('id', targetParent.id);

        if (updErr) {
          setRecError(updErr.message);
          return;
        }

        setFailedAttempts(0);
        setRecoveryOpen(false);
        setFamilyCode(fam.family_code);
        Alert.alert(
          'Account Recovered ✅',
          `Parent: ${targetParent.name}\nEmail: ${updatePayload.email || targetParent.email}\nNew PIN & Password saved!`
        );
      } else if (recoveryTab === 'password') {
        const cleanCode = recCode.trim().toUpperCase();
        const cleanEmail = recEmail.trim().toLowerCase();
        if (!cleanCode || !cleanEmail || !isValidPin(recSecret)) {
          setRecError('Enter Family Code, Parent Email, and current 4-digit PIN.');
          return;
        }
        if (!isValidPassword(recNewPassword)) {
          setRecError(PASSWORD_RULE_MSG);
          return;
        }

        const { fam } = await resolveFamily(cleanCode);
        if (!fam) {
          setRecError('Family Code not found.');
          return;
        }
        const { data: matches } = await supabase
          .from('profiles')
          .select('id')
          .eq('family_id', fam.id)
          .eq('role', 'parent')
          .ilike('email', cleanEmail)
          .eq('pin', recSecret)
          .limit(1);

        if (!matches || matches.length === 0) {
          recordFailedAttempt('Verification failed.');
          setRecError('Family Code, Email, or current PIN did not match.');
          return;
        }

        const hashedRecPwd = await hashPassword(recNewPassword);
        const { error: updErr } = await supabase
          .from('profiles')
          .update({ password: hashedRecPwd, updated_at: new Date().toISOString() })
          .eq('id', matches[0].id);

        if (updErr) {
          setRecError(updErr.message);
          return;
        }

        setFailedAttempts(0);
        setRecoveryOpen(false);
        Alert.alert('Password Reset ✅', 'Sign in with your email and new password!');
      } else {
        const cleanEmail = recEmail.trim().toLowerCase();
        if (!cleanEmail || !recSecret) {
          setRecError('Enter registered Parent Email and current Password.');
          return;
        }
        if (!isValidPin(recNewPin)) {
          setRecError(PIN_RULE_MSG);
          return;
        }

        const { data: parents } = await supabase
          .from('profiles')
          .select('*')
          .eq('role', 'parent')
          .ilike('email', cleanEmail)
          .limit(1);

        const parent = parents?.[0];
        const pwdCheck = await verifyPassword(recSecret, parent?.password);
        if (!parent || !pwdCheck.ok) {
          recordFailedAttempt('Email or Password incorrect.');
          setRecError('Email or current Password did not match.');
          return;
        }

        const { data: famMembers } = await supabase
          .from('profiles')
          .select('id, pin')
          .eq('family_id', parent.family_id);

        if ((famMembers || []).some((m: any) => m.pin === recNewPin && m.id !== parent.id)) {
          setRecError('PIN already used by another family member.');
          return;
        }

        const { error: updErr } = await supabase
          .from('profiles')
          .update({ pin: recNewPin, updated_at: new Date().toISOString() })
          .eq('id', parent.id);

        if (updErr) {
          setRecError(updErr.message);
          return;
        }

        setFailedAttempts(0);
        setRecoveryOpen(false);
        Alert.alert('PIN Reset ✅', 'Sign in with your Family Code and new 4-digit PIN!');
      }
    } finally {
      setRecBusy(false);
    }
  };

  const isPinScreen =
    authMode === 'child' || (authMode === 'parent' && parentMethod === 'pin');

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.root}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          {/* Branding */}
          <View style={styles.brandBlock}>
            <View style={styles.avatarRing}>
              <Image
                source={require('../../assets/logo.png')}
                style={styles.logo}
              />
            </View>
            <Text style={styles.appTitle}>Task Champs 🏆</Text>
            <Text style={styles.tagline}>LEARN • EARN • SAVE</Text>
          </View>

          {/* 3-Way Switcher */}
          <View style={styles.tabRow}>
            {(
              [
                { key: 'child', label: '👧 Child' },
                { key: 'parent', label: '🛡️ Parent' },
                { key: 'signup', label: '✨ New Family' },
              ] as const
            ).map((t) => {
              const active = authMode === t.key;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => {
                    setAuthMode(t.key);
                    setErrorMsg(null);
                    setPin('');
                  }}
                  style={[
                    styles.tabBtn,
                    active &&
                      (t.key === 'signup' ? styles.tabBtnGreen : styles.tabBtnActive),
                  ]}
                >
                  <Text
                    style={[styles.tabText, active && styles.tabTextActive]}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>⚠️ {errorMsg}</Text>
            </View>
          ) : null}

          {/* PIN KEYPAD (CHILD OR PARENT PIN) */}
          {isPinScreen && (
            <View style={styles.section}>
              <Text style={styles.inputLabelCenter}>FAMILY CODE</Text>
              <TextInput
                value={familyCode}
                onChangeText={(v) => setFamilyCode(v.toUpperCase())}
                placeholder="Enter Code"
                autoCapitalize="characters"
                style={styles.codeInput}
              />

              <Text style={styles.pinHeading}>
                {authMode === 'child' ? 'Enter Your Child PIN' : 'Enter Parent Quick PIN'}
              </Text>

              <View style={styles.dotsRow}>
                {[0, 1, 2, 3].map((idx) => (
                  <View
                    key={idx}
                    style={[styles.dot, pin.length > idx && styles.dotFilled]}
                  />
                ))}
              </View>

              <View style={styles.keypadGrid}>
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
                  <Pressable
                    key={n}
                    onPress={() => {
                      if (pin.length < 4) {
                        setErrorMsg(null);
                        setPin(pin + n);
                      }
                    }}
                    style={styles.keyBtn}
                  >
                    <Text style={styles.keyText}>{n}</Text>
                  </Pressable>
                ))}
                <Pressable
                  onPress={() => {
                    setPin('');
                    setErrorMsg(null);
                  }}
                  style={[styles.keyBtn, styles.keyClear]}
                >
                  <Text style={styles.keyClearText}>Clear</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    if (pin.length < 4) {
                      setErrorMsg(null);
                      setPin(pin + '0');
                    }
                  }}
                  style={styles.keyBtn}
                >
                  <Text style={styles.keyText}>0</Text>
                </Pressable>
                <Pressable
                  disabled={pin.length < 4 || loading}
                  onPress={() => void handlePinLogin()}
                  style={[
                    styles.keyBtn,
                    styles.keyGo,
                    (pin.length < 4 || loading) && styles.disabledBtn,
                  ]}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.keyGoText}>Go</Text>
                  )}
                </Pressable>
              </View>

              {authMode === 'parent' && (
                <View style={{ gap: 6, alignItems: 'center' }}>
                  <Pressable
                    onPress={() => {
                      setParentMethod('password');
                      setErrorMsg(null);
                    }}
                    style={styles.linkRow}
                  >
                    <Text style={styles.linkText}>
                      Or sign in with Email & Password →
                    </Text>
                  </Pressable>
                  <Pressable onPress={openRecoveryModal} style={styles.linkRow}>
                    <Text style={[styles.linkText, { color: COLORS.muted }]}>
                      Forgot PIN, Password, or Email?
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}

          {/* PARENT EMAIL + PASSWORD */}
          {authMode === 'parent' && parentMethod === 'password' && (
            <View style={styles.section}>
              <View style={styles.field}>
                <Text style={styles.label}>PARENT EMAIL</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="parent@email.com"
                  style={styles.input}
                />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>PASSWORD</Text>
                <PasswordInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="••••••••"
                />
              </View>
              <Pressable
                disabled={loading}
                onPress={() => void handleParentPasswordLogin()}
                style={[styles.primaryBtn, loading && styles.disabledBtn]}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>Sign In as Parent</Text>
                )}
              </Pressable>
              <Pressable
                onPress={() => {
                  setParentMethod('pin');
                  setErrorMsg(null);
                }}
                style={styles.linkRow}
              >
                <Text style={styles.linkText}>
                  ← Or sign in using Family Code + PIN
                </Text>
              </Pressable>
              <Pressable onPress={openRecoveryModal} style={styles.linkRow}>
                <Text style={[styles.linkText, { color: COLORS.muted }]}>
                  Forgot PIN, Password, or Email?
                </Text>
              </Pressable>
            </View>
          )}

          {/* NEW FAMILY SIGNUP */}
          {authMode === 'signup' && (
            <View style={styles.section}>
              <View style={styles.field}>
                <Text style={styles.label}>FAMILY NAME *</Text>
                <TextInput
                  value={newFamilyName}
                  onChangeText={setNewFamilyName}
                  placeholder="Your Family Name"
                  style={styles.input}
                />
              </View>
              <View style={styles.row2}>
                <View style={styles.flex1}>
                  <Text style={styles.label}>YOUR NAME *</Text>
                  <TextInput
                    value={parentName}
                    onChangeText={setParentName}
                    placeholder="Parent Name"
                    style={styles.input}
                  />
                </View>
                <View style={styles.flex1}>
                  <Text style={styles.label}>PARENT PIN *</Text>
                  <TextInput
                    value={signupPin}
                    onChangeText={(v) => setSignupPin(v.replace(/\D/g, ''))}
                    keyboardType="number-pad"
                    maxLength={4}
                    placeholder="4-digit PIN"
                    style={styles.input}
                  />
                </View>
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>PARENT EMAIL *</Text>
                <TextInput
                  value={signupEmail}
                  onChangeText={setSignupEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="parent@email.com"
                  style={styles.input}
                />
              </View>
              <View style={styles.field}>
                <Text style={styles.label}>PASSWORD (8+ ALPHANUMERIC) *</Text>
                <PasswordInput
                  value={signupPassword}
                  onChangeText={setSignupPassword}
                  placeholder="Min 8 letters & numbers"
                />
              </View>

              <View style={styles.childBox}>
                <Text style={styles.childBoxTitle}>
                  ✨ Add First Child (Optional)
                </Text>
                <View style={styles.row2}>
                  <TextInput
                    value={firstChildName}
                    onChangeText={setFirstChildName}
                    placeholder="Child Name"
                    style={[styles.input, styles.flex1, { backgroundColor: '#fff' }]}
                  />
                  <TextInput
                    value={firstChildPin}
                    onChangeText={(v) => setFirstChildPin(v.replace(/\D/g, ''))}
                    keyboardType="number-pad"
                    maxLength={4}
                    placeholder="4-digit PIN"
                    style={[styles.input, styles.flex1, { backgroundColor: '#fff' }]}
                  />
                </View>
              </View>

              <Pressable
                disabled={loading}
                onPress={() => void handleCreateFamily()}
                style={[styles.greenBtn, loading && styles.disabledBtn]}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    Create Family Workspace 🚀
                  </Text>
                )}
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Parent Account Recovery Modal */}
      <Modal visible={recoveryOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll} keyboardShouldPersistTaps="handled">
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>🔑 Recover Parent Account</Text>

              <View style={styles.tabRow}>
                {(
                  [
                    { key: 'backup', label: 'Backup Key' },
                    { key: 'password', label: 'Reset Pass' },
                    { key: 'pin', label: 'Reset PIN' },
                  ] as const
                ).map((t) => (
                  <Pressable
                    key={t.key}
                    onPress={() => {
                      setRecoveryTab(t.key);
                      setRecError(null);
                      setRecSecret('');
                    }}
                    style={[styles.tabBtn, recoveryTab === t.key && styles.tabBtnActive]}
                  >
                    <Text
                      style={[
                        styles.tabText,
                        recoveryTab === t.key && styles.tabTextActive,
                      ]}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {recError ? (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>⚠️ {recError}</Text>
                </View>
              ) : null}

              {recoveryTab !== 'pin' && (
                <View style={styles.field}>
                  <Text style={styles.label}>FAMILY CODE *</Text>
                  <TextInput
                    value={recCode}
                    onChangeText={(v) => setRecCode(v.toUpperCase())}
                    autoCapitalize="characters"
                    placeholder="Family Code"
                    style={styles.input}
                  />
                </View>
              )}

              <View style={styles.field}>
                <Text style={styles.label}>
                  {recoveryTab === 'backup'
                    ? 'PARENT EMAIL (OPTIONAL TO UPDATE)'
                    : 'REGISTERED PARENT EMAIL *'}
                </Text>
                <TextInput
                  value={recEmail}
                  onChangeText={setRecEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="parent@email.com"
                  style={styles.input}
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>
                  {recoveryTab === 'backup'
                    ? 'BACKUP RECOVERY KEY *'
                    : recoveryTab === 'password'
                    ? 'CURRENT 4-DIGIT PIN *'
                    : 'CURRENT PASSWORD *'}
                </Text>
                {recoveryTab === 'pin' ? (
                  <PasswordInput
                    value={recSecret}
                    onChangeText={setRecSecret}
                    placeholder="Current password"
                  />
                ) : (
                  <TextInput
                    value={recSecret}
                    onChangeText={(v) =>
                      setRecSecret(
                        recoveryTab === 'password'
                          ? v.replace(/\D/g, '')
                          : v.toUpperCase()
                      )
                    }
                    keyboardType={recoveryTab === 'password' ? 'number-pad' : 'default'}
                    maxLength={recoveryTab === 'password' ? 4 : undefined}
                    autoCapitalize={recoveryTab === 'backup' ? 'characters' : 'none'}
                    placeholder={
                      recoveryTab === 'backup' ? 'RC-XXXX-XXXX' : '4-digit PIN'
                    }
                    style={styles.input}
                  />
                )}
              </View>

              {recoveryTab !== 'pin' && (
                <View style={styles.field}>
                  <Text style={styles.label}>NEW PASSWORD (8+ ALPHANUMERIC) *</Text>
                  <PasswordInput
                    value={recNewPassword}
                    onChangeText={setRecNewPassword}
                    placeholder="Min 8 letters & numbers"
                  />
                </View>
              )}

              {recoveryTab !== 'password' && (
                <View style={styles.field}>
                  <Text style={styles.label}>NEW 4-DIGIT PIN *</Text>
                  <TextInput
                    value={recNewPin}
                    onChangeText={(v) => setRecNewPin(v.replace(/\D/g, ''))}
                    keyboardType="number-pad"
                    maxLength={4}
                    placeholder="4-digit PIN"
                    style={styles.input}
                  />
                </View>
              )}

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                <Pressable
                  onPress={() => setRecoveryOpen(false)}
                  style={[styles.modalBtn, { backgroundColor: COLORS.primaryLight }]}
                >
                  <Text style={{ color: COLORS.primary, fontWeight: '800' }}>Cancel</Text>
                </Pressable>
                <Pressable
                  disabled={recBusy}
                  onPress={() => void handleRecoverAccount()}
                  style={[styles.modalBtn, { backgroundColor: COLORS.primary }]}
                >
                  <Text style={{ color: '#fff', fontWeight: '800' }}>
                    {recBusy ? 'Saving...' : 'Recover ✅'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 18,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 28,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.primaryLight,
    shadowColor: '#7657E8',
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
    gap: 16,
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
  },
  brandBlock: { alignItems: 'center', gap: 6 },
  avatarRing: {
    width: 76,
    height: 76,
    borderRadius: 38,
    padding: 3,
    backgroundColor: COLORS.primary,
  },
  logo: { width: '100%', height: '100%', borderRadius: 35, backgroundColor: '#fff' },
  appTitle: { fontSize: 26, fontWeight: '800', color: COLORS.dark },
  tagline: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
    letterSpacing: 2.5,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.primaryLight,
    borderRadius: 99,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 99,
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: COLORS.primarySoft },
  tabBtnGreen: { backgroundColor: COLORS.success },
  tabText: { fontSize: 12, fontWeight: '700', color: '#4B4A6A' },
  tabTextActive: { color: '#fff' },
  errorBox: {
    backgroundColor: COLORS.dangerBg,
    borderColor: '#F06B9A',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  errorText: { color: COLORS.danger, fontSize: 12, fontWeight: '700' },
  section: { gap: 12 },
  inputLabelCenter: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.muted,
    textAlign: 'center',
    letterSpacing: 1,
  },
  codeInput: {
    alignSelf: 'center',
    width: 170,
    backgroundColor: COLORS.cardSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 14,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '900',
    color: COLORS.dark,
    letterSpacing: 3,
  },
  pinHeading: {
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.dark,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    paddingVertical: 4,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: COLORS.cardSoft,
    borderWidth: 2,
    borderColor: COLORS.primarySoft,
  },
  dotFilled: { backgroundColor: COLORS.primarySoft, transform: [{ scale: 1.15 }] },
  keypadGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    maxWidth: 270,
    alignSelf: 'center',
  },
  keyBtn: {
    width: 78,
    height: 50,
    borderRadius: 16,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontSize: 22, fontWeight: '700', color: COLORS.dark },
  keyClear: { backgroundColor: COLORS.dangerBg },
  keyClearText: { fontSize: 13, fontWeight: '800', color: COLORS.danger },
  keyGo: { backgroundColor: COLORS.primarySoft },
  keyGoText: { fontSize: 14, fontWeight: '800', color: '#fff' },
  field: { gap: 5 },
  label: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.dark,
    letterSpacing: 0.6,
  },
  input: {
    backgroundColor: COLORS.cardSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.dark,
  },
  row2: { flexDirection: 'row', gap: 10 },
  flex1: { flex: 1 },
  childBox: {
    backgroundColor: '#F9F7FF',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  childBoxTitle: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  greenBtn: {
    backgroundColor: COLORS.success,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  disabledBtn: { opacity: 0.55 },
  linkRow: { alignItems: 'center', paddingVertical: 4 },
  linkText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.55)',
    justifyContent: 'center',
    padding: 16,
  },
  modalScroll: { flexGrow: 1, justifyContent: 'center' },
  modalCard: { backgroundColor: '#fff', borderRadius: 24, padding: 18, gap: 10 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.dark },
  modalBtn: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
});
