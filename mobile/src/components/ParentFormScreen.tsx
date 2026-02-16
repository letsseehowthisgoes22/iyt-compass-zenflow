/**
 * ParentFormScreen — Multi-step parent authorization and contract form.
 *
 * Flow: questionnaire -> pdf-review (with signature capture) -> complete (email)
 *
 * Features:
 * - Step 1: Collapsible form sections for Authorization & Contract data
 * - Step 2: Full inline contract text preview with two signature capture fields
 * - Step 3: PDF generation, email delivery, and sharing
 * - Role-based access (admin/agent/parent can edit, clinician is read-only)
 * - Data persists to backend via API on each save/step transition
 * - Already-completed forms show a completed state with share option
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { format } from 'date-fns';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { getParentForm, updateParentForm } from '../api/parentForm';
import { generatePDF, emailPDF, sharePDF } from '../lib/pdfGenerator';
import { IYT_COMPANY_EMAIL, MONTH_NAMES } from '../constants';
import type { ParentForm, ParentFormUpdate } from '../types';

type FormStep = 'questionnaire' | 'pdf-review' | 'complete';
type SignatureFieldId = 'authorization' | 'contract' | 'agency';

interface ParentFormScreenProps {
  tripId: number;
}


export default function ParentFormScreen({ tripId }: ParentFormScreenProps) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);

  // Data
  const [form, setForm] = useState<ParentForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Step
  const [currentStep, setCurrentStep] = useState<FormStep>('questionnaire');

  // Section collapse state
  const [authSectionExpanded, setAuthSectionExpanded] = useState(true);
  const [contractSectionExpanded, setContractSectionExpanded] = useState(true);

  // Form fields (authorization)
  const [legalGuardianName, setLegalGuardianName] = useState('');
  const [youthName, setYouthName] = useState('');
  const [youthDob, setYouthDob] = useState('');
  const [relationshipToYouth, setRelationshipToYouth] = useState('');
  const [address, setAddress] = useState('');
  const [phoneNumbers, setPhoneNumbers] = useState('');
  const [medicalHistory, setMedicalHistory] = useState('');
  const [insuranceProvider, setInsuranceProvider] = useState('');
  const [policyNumber, setPolicyNumber] = useState('');
  const [insurancePhone, setInsurancePhone] = useState('');
  const [personalInterests, setPersonalInterests] = useState('');
  const [behavioralHistory, setBehavioralHistory] = useState('');

  // Form fields (contract)
  const [clientName, setClientName] = useState('');
  const [facilityName, setFacilityName] = useState('');
  const [facilityLocation, setFacilityLocation] = useState('');
  const [clientPrintedName, setClientPrintedName] = useState('');

  // Form fields (additional)
  const [referralSource, setReferralSource] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');

  // Signature state
  const [authSignature, setAuthSignature] = useState<string | null>(null);
  const [contractSignature, setContractSignature] = useState<string | null>(null);
  const [agencySignature, setAgencySignature] = useState<string | null>(null);
  const [agencyPrintedName, setAgencyPrintedName] = useState('');
  const [signatureModalVisible, setSignatureModalVisible] = useState(false);
  const [activeSignatureField, setActiveSignatureField] = useState<SignatureFieldId | null>(null);
  const [tempSignaturePaths, setTempSignaturePaths] = useState<string[]>([]);
  const [tempCurrentPath, setTempCurrentPath] = useState('');
  // Ref mirrors tempCurrentPath so gesture callbacks always read the latest value.
  const tempCurrentPathRef = useRef('');

  // Email modal state
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [generatedPdfUri, setGeneratedPdfUri] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [guardianEmail, setGuardianEmail] = useState('');
  const [additionalEmails, setAdditionalEmails] = useState<string[]>([]);
  const [newEmailInput, setNewEmailInput] = useState('');

  // Access control
  const canEdit = user && ['admin', 'agent', 'parent'].includes(user.role);

  // ─── Fetch ────────────────────────────────────────────────────

  const fetchForm = useCallback(async () => {
    try {
      setError(null);
      const data = await getParentForm(tripId);
      setForm(data);

      // Populate fields
      setLegalGuardianName(data.legal_guardian_name ?? '');
      setYouthName(data.youth_name ?? '');
      setYouthDob(data.youth_dob ?? '');
      setRelationshipToYouth(data.relationship_to_youth ?? '');
      setAddress(data.address ?? '');
      setPhoneNumbers(data.phone_numbers ?? '');
      setMedicalHistory(data.medical_history ?? '');
      setInsuranceProvider(data.insurance_provider ?? '');
      setPolicyNumber(data.policy_number ?? '');
      setInsurancePhone(data.insurance_phone ?? '');
      setPersonalInterests(data.personal_interests ?? '');
      setBehavioralHistory(data.behavioral_history ?? '');
      setClientName(data.client_name ?? '');
      setFacilityName(data.facility_name ?? '');
      setFacilityLocation(data.facility_location ?? '');
      setClientPrintedName(data.client_printed_name ?? '');
      setReferralSource(data.referral_source ?? '');
      setAdditionalInfo(data.additional_info ?? '');
      setAuthSignature(data.authorization_signature ?? null);
      setContractSignature(data.contract_signature ?? null);
      setAgencySignature(data.agency_signature ?? null);
      setAgencyPrintedName(data.agency_printed_name ?? '');
      setGuardianEmail(data.guardian_email ?? '');
      setAdditionalEmails(data.additional_emails ?? []);
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Failed to load parent form');
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => {
    fetchForm();
  }, [fetchForm]);

  // ─── Build payload ────────────────────────────────────────────

  const buildUpdatePayload = useCallback((): ParentFormUpdate => {
    if (!form) return {};
    const updates: ParentFormUpdate = {};

    if (legalGuardianName !== (form.legal_guardian_name ?? ''))
      updates.legal_guardian_name = legalGuardianName;
    if (youthName !== (form.youth_name ?? ''))
      updates.youth_name = youthName;
    if (youthDob !== (form.youth_dob ?? ''))
      updates.youth_dob = youthDob;
    if (relationshipToYouth !== (form.relationship_to_youth ?? ''))
      updates.relationship_to_youth = relationshipToYouth;
    if (address !== (form.address ?? ''))
      updates.address = address;
    if (phoneNumbers !== (form.phone_numbers ?? ''))
      updates.phone_numbers = phoneNumbers;
    if (medicalHistory !== (form.medical_history ?? ''))
      updates.medical_history = medicalHistory;
    if (insuranceProvider !== (form.insurance_provider ?? ''))
      updates.insurance_provider = insuranceProvider;
    if (policyNumber !== (form.policy_number ?? ''))
      updates.policy_number = policyNumber;
    if (insurancePhone !== (form.insurance_phone ?? ''))
      updates.insurance_phone = insurancePhone;
    if (referralSource !== (form.referral_source ?? ''))
      updates.referral_source = referralSource;
    if (additionalInfo !== (form.additional_info ?? ''))
      updates.additional_info = additionalInfo;
    if (personalInterests !== (form.personal_interests ?? ''))
      updates.personal_interests = personalInterests;
    if (behavioralHistory !== (form.behavioral_history ?? ''))
      updates.behavioral_history = behavioralHistory;
    if (clientName !== (form.client_name ?? ''))
      updates.client_name = clientName;
    if (facilityName !== (form.facility_name ?? ''))
      updates.facility_name = facilityName;
    if (facilityLocation !== (form.facility_location ?? ''))
      updates.facility_location = facilityLocation;
    if (clientPrintedName !== (form.client_printed_name ?? ''))
      updates.client_printed_name = clientPrintedName;
    if (authSignature !== (form.authorization_signature ?? null))
      updates.authorization_signature = authSignature ?? undefined;
    if (contractSignature !== (form.contract_signature ?? null))
      updates.contract_signature = contractSignature ?? undefined;
    if (agencySignature !== (form.agency_signature ?? null))
      updates.agency_signature = agencySignature ?? undefined;
    if (agencyPrintedName !== (form.agency_printed_name ?? ''))
      updates.agency_printed_name = agencyPrintedName;
    if (guardianEmail !== (form.guardian_email ?? ''))
      updates.guardian_email = guardianEmail;
    const prevAdditional = form.additional_emails ?? [];
    if (JSON.stringify(additionalEmails) !== JSON.stringify(prevAdditional))
      updates.additional_emails = additionalEmails;

    return updates;
  }, [
    form, legalGuardianName, youthName, youthDob, relationshipToYouth,
    address, phoneNumbers, medicalHistory, insuranceProvider, policyNumber,
    insurancePhone, referralSource, additionalInfo, personalInterests,
    behavioralHistory, clientName, facilityName, facilityLocation,
    clientPrintedName, authSignature, contractSignature, agencySignature,
    agencyPrintedName, guardianEmail, additionalEmails,
  ]);

  // ─── Save ─────────────────────────────────────────────────────

  const handleSave = useCallback(async (): Promise<ParentForm | null> => {
    const updates = buildUpdatePayload();
    if (Object.keys(updates).length === 0) return form;

    setSubmitting(true);
    try {
      const updated = await updateParentForm(tripId, updates);
      setForm(updated);
      return updated;
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.detail ?? 'Failed to save form');
      return null;
    } finally {
      setSubmitting(false);
    }
  }, [tripId, buildUpdatePayload, form]);

  // ─── Signature gesture ────────────────────────────────────────

  const signaturePanGesture = Gesture.Pan()
    .onStart((e) => {
      const path = `M ${e.x} ${e.y}`;
      tempCurrentPathRef.current = path;
      setTempCurrentPath(path);
    })
    .onUpdate((e) => {
      tempCurrentPathRef.current += ` L ${e.x} ${e.y}`;
      setTempCurrentPath(tempCurrentPathRef.current);
    })
    .onEnd(() => {
      const completedPath = tempCurrentPathRef.current;
      if (completedPath) {
        setTempSignaturePaths((prev) => [...prev, completedPath]);
      }
      tempCurrentPathRef.current = '';
      setTempCurrentPath('');
    });

  const openSignatureModal = (fieldId: SignatureFieldId) => {
    if (!canEdit) return;
    setActiveSignatureField(fieldId);
    setTempSignaturePaths([]);
    setTempCurrentPath('');
    setSignatureModalVisible(true);
  };

  const clearTempSignature = () => {
    setTempSignaturePaths([]);
    tempCurrentPathRef.current = '';
    setTempCurrentPath('');
  };

  const applySignature = () => {
    if (activeSignatureField && tempSignaturePaths.length > 0) {
      const joined = tempSignaturePaths.join('|');
      if (activeSignatureField === 'authorization') {
        setAuthSignature(joined);
      } else if (activeSignatureField === 'contract') {
        setContractSignature(joined);
      } else if (activeSignatureField === 'agency') {
        setAgencySignature(joined);
      }
    }
    setSignatureModalVisible(false);
    setActiveSignatureField(null);
    setTempSignaturePaths([]);
    tempCurrentPathRef.current = '';
    setTempCurrentPath('');
  };

  // ─── Step transitions ─────────────────────────────────────────

  const proceedToReview = async () => {
    // Validate required fields before allowing contract review
    const missing: string[] = [];
    if (!legalGuardianName.trim()) missing.push('Legal Guardian Name');
    if (!youthName.trim()) missing.push('Youth Name');
    if (!youthDob.trim()) missing.push('Youth Date of Birth');
    if (missing.length > 0) {
      Alert.alert(
        'Required Fields',
        `Please fill in the following before proceeding:\n\n${missing.join('\n')}`,
      );
      return;
    }

    // Save current form data before transitioning
    const saved = await handleSave();
    if (!saved) return;
    setCurrentStep('pdf-review');
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const submitForm = async () => {
    if (!authSignature || !contractSignature) {
      Alert.alert('Signatures Required', 'Please sign both signature fields before submitting.');
      return;
    }

    setIsProcessing(true);
    try {
      // Save signatures + mark completed
      const updates = buildUpdatePayload();
      updates.status = 'completed';
      updates.authorization_signature = authSignature;
      updates.contract_signature = contractSignature;
      if (agencySignature) updates.agency_signature = agencySignature;
      if (agencyPrintedName.trim()) updates.agency_printed_name = agencyPrintedName.trim();
      updates.send_to_guardian = !!(guardianEmail.trim());
      updates.guardian_email = guardianEmail.trim() || undefined;
      updates.additional_emails = additionalEmails.filter((e) => e.trim());

      const completed = await updateParentForm(tripId, updates);
      setForm(completed);

      // Generate PDF — if this fails, we still show the completed state
      // since the user can retry via the "View / Share" button.
      const pdfUri = await generatePDF(completed);
      setGeneratedPdfUri(pdfUri);
      setCurrentStep('complete');
      if (pdfUri) {
        setShowEmailModal(true);
      } else {
        Alert.alert(
          'PDF Generation Failed',
          'The contract was saved successfully but the PDF could not be generated right now. You can try again from the completed form view.',
        );
      }
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.detail ?? 'Failed to submit form');
    } finally {
      setIsProcessing(false);
    }
  };

  // ─── Email handling ────────────────────────────────────────────

  const buildRecipientList = (): string[] => {
    const recipients = [IYT_COMPANY_EMAIL];
    if (guardianEmail.trim()) recipients.push(guardianEmail.trim());
    additionalEmails.forEach((e) => {
      if (e.trim()) recipients.push(e.trim());
    });
    return recipients;
  };

  const sendEmail = async () => {
    if (!generatedPdfUri) return;
    try {
      await emailPDF(
        generatedPdfUri,
        buildRecipientList(),
        youthName,
        legalGuardianName,
      );
      setShowEmailModal(false);
    } catch (err) {
      console.error('Email error:', err);
      Alert.alert('Error', 'Failed to send email. You can still share the document.');
    }
  };

  const handleSharePdf = async () => {
    if (!generatedPdfUri) return;
    try {
      await sharePDF(generatedPdfUri);
    } catch (err) {
      console.error('Share error:', err);
    }
  };

  const addEmail = () => {
    const email = newEmailInput.trim();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !additionalEmails.includes(email)) {
      setAdditionalEmails([...additionalEmails, email]);
      setNewEmailInput('');
    }
  };

  const removeEmail = (email: string) => {
    setAdditionalEmails(additionalEmails.filter((e) => e !== email));
  };

  // ─── Render helpers ────────────────────────────────────────────

  const renderField = (
    label: string,
    value: string,
    onChange: (val: string) => void,
    options?: {
      multiline?: boolean;
      placeholder?: string;
      keyboardType?: 'default' | 'email-address' | 'phone-pad';
    },
  ) => (
    <View style={styles.fieldGroup}>
      <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
        {label}
      </Text>
      <TextInput
        style={[
          styles.fieldInput,
          options?.multiline && styles.multilineInput,
          {
            backgroundColor: colors.background,
            borderColor: colors.border,
            color: colors.text,
          },
        ]}
        value={value}
        onChangeText={onChange}
        placeholder={options?.placeholder ?? ''}
        placeholderTextColor={colors.textSecondary}
        multiline={options?.multiline}
        editable={canEdit !== false}
        keyboardType={options?.keyboardType}
      />
    </View>
  );

  const renderSection = (
    title: string,
    expanded: boolean,
    onToggle: () => void,
    content: React.ReactNode,
  ) => (
    <View
      style={[
        styles.section,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <TouchableOpacity
        style={styles.sectionHeader}
        onPress={onToggle}
        activeOpacity={0.7}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          {title}
        </Text>
        <Text style={[styles.chevron, { color: colors.textSecondary }]}>
          {expanded ? '\u25BC' : '\u25B6'}
        </Text>
      </TouchableOpacity>
      {expanded && <View style={styles.sectionContent}>{content}</View>}
    </View>
  );

  const renderSignatureField = (
    label: string,
    fieldId: SignatureFieldId,
    isSigned: boolean,
  ) => (
    <View style={styles.signatureFieldWrapper}>
      <TouchableOpacity
        onPress={() => openSignatureModal(fieldId)}
        style={[
          styles.signatureField,
          {
            borderColor: isSigned ? colors.success : colors.warning,
            borderStyle: isSigned ? 'solid' : 'dashed',
            backgroundColor: isSigned
              ? `${colors.success}15`
              : `${colors.warning}15`,
          },
        ]}
        activeOpacity={0.7}
      >
        {isSigned ? (
          <View style={styles.signatureFieldInner}>
            <Text style={[styles.signatureCheckmark, { color: colors.success }]}>
              {'\u2713'}
            </Text>
            <Text style={[styles.signatureFieldText, { color: colors.success }]}>
              Signed — Tap to re-sign
            </Text>
          </View>
        ) : (
          <View style={styles.signatureFieldInner}>
            <Text style={[styles.signatureFieldText, { color: colors.warning }]}>
              TAP TO SIGN
            </Text>
          </View>
        )}
      </TouchableOpacity>
      <Text style={{ color: '#000', fontSize: 12, marginTop: 4 }}>{label}</Text>
    </View>
  );

  // ─── Loading & Error ──────────────────────────────────────────

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error || !form) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorText, { color: colors.error }]}>
          {error ?? 'Form not found'}
        </Text>
        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: colors.primary }]}
          onPress={fetchForm}
        >
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ─── Already completed ────────────────────────────────────────

  if (form.status === 'completed' && currentStep === 'questionnaire') {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.completedContainer}>
          <View style={[styles.completedIcon, { backgroundColor: colors.successBg }]}>
            <Text style={{ fontSize: 48 }}>{'\u2713'}</Text>
          </View>
          <Text style={[styles.completedTitle, { color: colors.text }]}>
            Form Completed
          </Text>
          <Text style={[styles.completedSubtitle, { color: colors.textSecondary }]}>
            {form.completed_at
              ? `Signed on ${format(new Date(form.completed_at), 'MMMM d, yyyy')}`
              : 'This form has been completed.'}
          </Text>

          <TouchableOpacity
            style={[styles.shareButton, { backgroundColor: colors.primary }]}
            onPress={async () => {
              setIsProcessing(true);
              try {
                const pdfUri = await generatePDF(form);
                if (pdfUri) await sharePDF(pdfUri);
              } catch {
                Alert.alert('Error', 'Failed to generate PDF.');
              } finally {
                setIsProcessing(false);
              }
            }}
            disabled={isProcessing}
          >
            {isProcessing ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={styles.shareButtonText}>View / Share Signed Document</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const allSignaturesComplete = !!authSignature && !!contractSignature;

  const today = new Date();
  const todayDay = today.getDate();
  const todayMonth = MONTH_NAMES[today.getMonth()];
  const todayYear = today.getFullYear();

  // Format DOB to match the PDF template: "the ___ day of ______________, _______"
  let dobDisplay = '_____ day of ______________, _______';
  if (youthDob) {
    try {
      const d = new Date(youthDob);
      if (!isNaN(d.getTime())) {
        dobDisplay = `${d.getDate()} day of ${MONTH_NAMES[d.getMonth()]}, ${d.getFullYear()}`;
      }
    } catch {
      // If parsing fails, fall back to blanks
    }
  }

  // ─── STEP 1: Questionnaire ────────────────────────────────────

  if (currentStep === 'questionnaire') {
    return (
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={[styles.container, { backgroundColor: colors.background }]}>
          {/* Step indicator */}
          <View style={[styles.stepBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
            <Text style={[styles.stepBarText, { color: colors.textSecondary }]}>
              Step 1 of 2
            </Text>
          </View>

          <ScrollView
            ref={scrollRef}
            style={styles.scrollView}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {/* Authorization Form Section */}
            {renderSection(
              'Guardian & Youth Information',
              authSectionExpanded,
              () => setAuthSectionExpanded(!authSectionExpanded),
              <>
                {renderField('Legal Guardian Name', legalGuardianName, setLegalGuardianName, {
                  placeholder: 'Full legal name',
                })}
                {renderField('Relationship to Youth', relationshipToYouth, setRelationshipToYouth, {
                  placeholder: 'e.g., Parent, Legal Guardian',
                })}
                {renderField('Address', address, setAddress, {
                  multiline: true,
                  placeholder: 'Street address, city, state, zip',
                })}
                {renderField('Phone Numbers', phoneNumbers, setPhoneNumbers, {
                  placeholder: 'Contact phone numbers',
                  keyboardType: 'phone-pad',
                })}
                {renderField('Email', guardianEmail, setGuardianEmail, {
                  placeholder: 'guardian@email.com',
                  keyboardType: 'email-address',
                })}
                {renderField('Youth Name', youthName, setYouthName, {
                  placeholder: 'Full legal name of youth',
                })}
                {renderField('Youth Date of Birth', youthDob, setYouthDob, {
                  placeholder: 'YYYY-MM-DD',
                })}
                {renderField('Medical History', medicalHistory, setMedicalHistory, {
                  multiline: true,
                  placeholder: 'Health conditions, allergies, medications...',
                })}
                {renderField('Insurance Provider', insuranceProvider, setInsuranceProvider, {
                  placeholder: 'Company name',
                })}
                {renderField('Policy Number', policyNumber, setPolicyNumber, {
                  placeholder: 'Policy #',
                })}
                {renderField('Insurance Phone', insurancePhone, setInsurancePhone, {
                  placeholder: 'Insurance contact number',
                  keyboardType: 'phone-pad',
                })}
                {renderField('Personal Interests', personalInterests, setPersonalInterests, {
                  multiline: true,
                  placeholder: 'Sports, music, hobbies...',
                })}
                {renderField('Behavioral History', behavioralHistory, setBehavioralHistory, {
                  multiline: true,
                  placeholder: 'Relevant behavioral history',
                })}
                {renderField('How Were You Referred?', referralSource, setReferralSource, {
                  placeholder: 'Name / Organization',
                })}
                {renderField('Additional Information', additionalInfo, setAdditionalInfo, {
                  multiline: true,
                  placeholder: 'Any other information relevant to the transport',
                })}
              </>,
            )}

            {/* Contract Form Section */}
            {renderSection(
              'Contract & Facility Information',
              contractSectionExpanded,
              () => setContractSectionExpanded(!contractSectionExpanded),
              <>
                {renderField('Client Name', clientName, setClientName, {
                  placeholder: 'Usually same as guardian name',
                })}
                {renderField('Facility Name', facilityName, setFacilityName, {
                  placeholder: 'Treatment center name',
                })}
                {renderField('Facility Location', facilityLocation, setFacilityLocation, {
                  multiline: true,
                  placeholder: 'City, State',
                })}
                {renderField('Client Printed Name', clientPrintedName, setClientPrintedName, {
                  placeholder: 'Printed name for signature page',
                })}
                {user?.role === 'admin' && renderField('Agency Rep Printed Name', agencyPrintedName, setAgencyPrintedName, {
                  placeholder: 'Interactive Health rep name',
                })}
              </>,
            )}
          </ScrollView>

          {/* Continue Button */}
          {canEdit && (
            <View
              style={[
                styles.bottomBar,
                {
                  backgroundColor: colors.background,
                  borderTopColor: colors.border,
                  paddingBottom: insets.bottom + 16,
                },
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.primaryButton,
                  { backgroundColor: colors.primary },
                  submitting && styles.buttonDisabled,
                ]}
                onPress={proceedToReview}
                disabled={submitting}
                activeOpacity={0.8}
              >
                {submitting ? (
                  <ActivityIndicator color="#ffffff" size="small" />
                ) : (
                  <Text style={styles.primaryButtonText}>
                    Review & Sign Contract  {'\u203A'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    );
  }

  // ─── STEP 2: PDF Review with Signatures ───────────────────────

  if (currentStep === 'pdf-review') {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Step indicator */}
        <View style={[styles.stepBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <View style={styles.stepBarRow}>
            <TouchableOpacity onPress={() => setCurrentStep('questionnaire')}>
              <Text style={[styles.stepBarBack, { color: colors.primary }]}>
                {'\u2039'} Back
              </Text>
            </TouchableOpacity>
            <Text style={[styles.stepBarText, { color: colors.textSecondary }]}>
              Step 2 of 2
            </Text>
            <View style={styles.signatureProgress}>
              <View
                style={[
                  styles.sigDot,
                  { backgroundColor: authSignature ? colors.success : colors.border },
                ]}
              >
                {authSignature && (
                  <Text style={styles.sigDotCheck}>{'\u2713'}</Text>
                )}
              </View>
              <View
                style={[
                  styles.sigDot,
                  { backgroundColor: contractSignature ? colors.success : colors.border },
                ]}
              >
                {contractSignature && (
                  <Text style={styles.sigDotCheck}>{'\u2713'}</Text>
                )}
              </View>
              <View
                style={[
                  styles.sigDot,
                  { backgroundColor: agencySignature ? colors.success : colors.border },
                ]}
              >
                {agencySignature && (
                  <Text style={styles.sigDotCheck}>{'\u2713'}</Text>
                )}
              </View>
              <Text style={[styles.sigCount, { color: colors.textSecondary }]}>
                {[authSignature, contractSignature, agencySignature].filter(Boolean).length}/3
              </Text>
            </View>
          </View>
        </View>

        {/* Contract Document */}
        <ScrollView
          ref={scrollRef}
          style={styles.scrollView}
          contentContainerStyle={{ paddingBottom: 120 }}
        >
          <View style={styles.contractPaper}>
            {/* PAGE 1 */}
            <View style={styles.contractPage}>
              <Text style={styles.contractCompany}>Interactive Health, LLC</Text>
              <Text style={styles.contractTitle}>
                TRANSPORTATION OF YOUTH AUTHORIZATION FORM
              </Text>

              <Text style={styles.contractParagraph}>
                <Text style={styles.contractFill}>{legalGuardianName || '________________'}</Text>
                , hereinafter referred to as Legal Guardian, hereby contracts
                Interactive Health, LLC, hereinafter referred to as Agency, to
                provide the following services: Transport and custody of{' '}
                <Text style={styles.contractFill}>{youthName || '________________________'}</Text>
                , with their Date of Birth being the{' '}
                <Text style={styles.contractFill}>{dobDisplay}</Text>,
              </Text>

              <Text style={styles.contractParagraph}>
                Legal Guardian affirms that he/she is the permanent legal
                custodian and caregiver of Youth and that Youth is under the
                authority of Legal Guardian. Legal Guardian appoints Agency to
                stand in as custodian of Youth in all matters related to the
                location, care, custody, and transportation of Youth and grants
                to Agency a temporary power of attorney and temporary
                guardianship in all matters relative to the care and custody of
                Youth during the course of Agency{'\u2019'}s contact and
                transportation of Youth. Agency has the authority, herein granted
                by Legal Guardian, to escort and maintain custody of Youth until
                such time as Youth can safely be delivered to a location
                designated by Legal Guardian. Legal Guardian grants to Agency all
                necessary authority to act on behalf of Legal Guardian, including
                the use of force to restrain Youth, if deemed necessary in Agency
                {'\u2019'}s sole discretion, to assure Youth{'\u2019'}s safety or
                the safety of Agency{'\u2019'}s agents. All rights and authority
                herein granted to Agency shall extend to any and all persons
                appointed by Agency. Any facsimile or photocopy of this document
                shall have the same legal authority and acceptance as the
                original.
              </Text>

              <Text style={styles.contractParagraph}>
                Signed and sealed on this{' '}
                <Text style={styles.contractFill}>{todayDay}</Text> day of{' '}
                <Text style={styles.contractFill}>{todayMonth}</Text>, {todayYear}.
              </Text>

              <View style={{ marginBottom: 16 }}>
                <Text style={styles.contractSmall}>________________________</Text>
                <Text style={styles.contractSmall}>
                  Legal Guardian(s) printed name:{' '}
                  <Text style={styles.contractFill}>{legalGuardianName}</Text>
                </Text>
              </View>

              {renderSignatureField(
                'Legal Guardian(s) signature',
                'authorization',
                !!authSignature,
              )}

              <View style={{ marginTop: 16 }}>
                <Text style={styles.contractSmall}>
                  Relationship of Legal Guardian to Youth:{' '}
                  <Text style={styles.contractFill}>
                    {relationshipToYouth || '____________________________'}
                  </Text>
                </Text>
              </View>
              <View style={{ marginTop: 12 }}>
                <Text style={styles.contractSmall}>
                  Address:{' '}
                  <Text style={styles.contractFill}>
                    {address || '_________________________________________________________________'}
                  </Text>
                </Text>
              </View>
              <View style={{ marginTop: 12 }}>
                <Text style={styles.contractSmall}>
                  Telephone numbers (please list all phone numbers we can use to
                  contact you during the transport):
                </Text>
                <Text style={[styles.contractFill, styles.contractSmall, { marginTop: 4 }]}>
                  {phoneNumbers || '__________________________________________________________________'}
                </Text>
              </View>
              <Text style={styles.pageNumber}>1</Text>
            </View>

            <View style={styles.pageDivider} />

            {/* PAGE 2 */}
            <View style={styles.contractPage}>
              <Text style={styles.contractParagraph}>
                Subject{'\u2019'}s medical history, as it relates to any health
                conditions, allergies, needs or risks:
              </Text>
              <Text style={[styles.contractFill, styles.contractSmall, { marginBottom: 16 }]}>
                {medicalHistory || '__________________________________________________________________________'}
              </Text>

              <Text style={styles.contractSmall}>
                How were you referred/did you hear about our services?{' '}
                <Text style={styles.contractFill}>
                  {referralSource || '_________________________'}
                </Text>
              </Text>
              <Text style={[styles.contractSmall, { fontStyle: 'italic', marginBottom: 16 }]}>
                (Name/Organization?)
              </Text>

              <Text style={styles.contractParagraph}>
                Insurance information (in case of emergency):
              </Text>
              <Text style={styles.contractSmall}>
                Provider:{' '}
                <Text style={styles.contractFill}>
                  {insuranceProvider || '_______________________________'}
                </Text>
              </Text>
              <Text style={styles.contractSmall}>
                Policy number:{' '}
                <Text style={styles.contractFill}>
                  {policyNumber || '_________________'}
                </Text>
              </Text>
              <Text style={[styles.contractSmall, { marginBottom: 16 }]}>
                Telephone number:{' '}
                <Text style={styles.contractFill}>
                  {insurancePhone || '__________________________________________________________'}
                </Text>
              </Text>

              {renderSignatureField(
                'Agency signature',
                'agency',
                !!agencySignature,
              )}

              <Text style={[styles.contractSmall, { fontWeight: '600', lineHeight: 20 }]}>
                Please attach a separate sheet of paper to include: any
                additional information for the authorization form; information
                regarding Youth{'\u2019'}s personal interests (sports, music, hobbies,
                etc.); and any information regarding whether or not Youth has any
                history of threatening or exhibiting violence towards self or
                others, history of drugs, etc.
              </Text>

              <Text style={[styles.contractSmall, { marginTop: 16 }]}>
                ---Contract For Services Continued on the Following Page
              </Text>
              <Text style={styles.pageNumber}>2</Text>
            </View>

            <View style={styles.pageDivider} />

            {/* PAGE 3 */}
            <View style={styles.contractPage}>
              <Text style={[styles.contractTitle, { marginBottom: 16 }]}>
                CONTRACT FOR TRANSPORT SERVICES
              </Text>

              <Text style={styles.contractParagraph}>
                Interactive Health, LLC, a Texas Limited Liability Company,
                hereinafter referred to as Interactive, and{' '}
                <Text style={styles.contractFill}>
                  {clientName || legalGuardianName || '___________________________________'}
                </Text>
                , the undersigned client, hereinafter referred to as Client,
                hereby agree and contract for certain private investigations
                and/or services according to the terms of this contract.
              </Text>

              <Text style={styles.contractParagraph}>
                1. The Client hereby retains and authorizes Interactive to
                transport the youth known as{' '}
                <Text style={styles.contractFill}>
                  {youthName || '_________________________________'}
                </Text>
                , hereinafter referred to as Youth, to the following program
                facility,{' '}
                <Text style={styles.contractFill}>
                  {facilityName || '_______________________________________'}
                </Text>{' '}
                located in{' '}
                <Text style={styles.contractFill}>
                  {facilityLocation || '_____________________________________________'}
                </Text>{' '}
                that Client selected. Client shall provide Interactive with
                copies of all admission paperwork related to Youth{'\u2019'}s stay
                at the
                facility, including any confirmation numbers/acceptance of
                admission paperwork.
              </Text>

              <Text style={styles.contractParagraph}>
                2. Interactive will exercise all reasonable care when
                transporting Youth. However, Client understands and agrees that
                the transportation of at-risk youth is not something that can be
                reasonably predicted and sometimes requires that the transporting
                agents use a reasonable amount of force to restrain the Youth for
                both the Youth{'\u2019'}s safety, and the transporting agents
                {'\u2019'} safety.
                Client expressly and unconditionally grants to Interactive and
                any agents/employees used by Interactive the right to use their
                discretion when transporting Youth, with the express
                understanding and consent that said discretion could involve the
                reasonable use of force or restraint.
              </Text>

              <Text style={styles.contractParagraph}>
                3. Interactive covenants that when transporting Youth, it will
                use two-person teams for said transportation. Client agrees and
                understands that the {'\u201C'}lead{'\u201D'} member of the
                transportation team is the person whom Client will contact in
                the event of any emergencies. Should the facility designated by
                Client cancel the reservation after Interactive has taken custody
                of Youth, Client will contact both Interactive, at the number
                and email address set forth below, as well as the {'\u201C'}lead
                {'\u201D'} member to advise them of the cancellation and
                Client{'\u2019'}s intention concerning the transport.
              </Text>

              <Text style={styles.contractParagraph}>
                4. Interactive and Client agree that:
              </Text>

              <Text style={[styles.contractParagraph, { paddingLeft: 16 }]}>
                A. The fee paid by Client to transport will be in itinerary or
                via Paypal. Said fee does not include any necessary and customary
                out-of-pocket expenses incurred by Interactive directly related
                to the transportation of Youth.
              </Text>

              <Text style={styles.pageNumber}>3</Text>
            </View>

            <View style={styles.pageDivider} />

            {/* PAGE 4 */}
            <View style={styles.contractPage}>
              <Text style={[styles.contractParagraph, { paddingLeft: 16 }]}>
                B. Client will reimburse Interactive for all lodging and meal
                expenses incurred that are related to the transportation of
                Youth, including any such costs incurred by the transport team in
                returning to Texas. Interactive and Client agree that for
                purposes of this Agreement, lodging at a mid-level Hilton hotel
                or Sheraton, or similar type chain is reasonable because of the
                safety issues involved with the transportation of Youth. The
                transport team can exercise its discretion when incurring meal
                expenses; however, Client and Interactive agree that, absent
                unusual circumstances.
              </Text>

              <Text style={[styles.contractParagraph, { paddingLeft: 16 }]}>
                C. Client is also responsible for all other miscellaneous
                out-of-pocket expenses incurred on behalf of, including but not
                limited to telephone toll calls outside the United States of
                America, any highway tolls, airfare, vehicle rental, and other
                such expenses related to the transportation of Youth.
              </Text>

              <Text style={[styles.contractParagraph, { paddingLeft: 16 }]}>
                D. In those cases where Client terminates the transportation of
                Youth after Interactive has taken custody of Youth for whatever
                reason, even if the facility cancels the reservation, Client is
                still liable to Interactive for all expenses and fees incurred by
                Interactive. In such cases, Interactive may in its sole
                discretion, reduce the fee for services provided up to the
                cancellation.
              </Text>

              <Text style={[styles.contractParagraph, { paddingLeft: 16 }]}>
                E. Client shall pay prior to the team departing. Payment must be
                paid by cash, certified check, money order, Paypal, or credit
                card before any work is commenced and said retainer is in
                consideration of Client{'\u2019'}s desire to initiate the
                transportation. It is agreed that if said transportation is
                canceled, hourly fees and expenses earned and/or incurred by
                Interactive as outlined above, shall be deducted from the
                retainer and the balance returned to Client within thirty days.
              </Text>

              <Text style={[styles.contractParagraph, { paddingLeft: 16 }]}>
                F. Refund Policy. In the event that the client cancels the
                transport services our policy is as follows. If the Client
                cancels within 12 hours of the scheduled transport date,
                Interactive Health, LLC will refund 25% of the transport fee,
                excluding any costs incurred prior to the cancellation. If the
                Client cancels with more than 12 hours but less than 24 hours
                notice, Interactive Health, LLC will refund 90% of the transport
                fee, excluding any costs already incurred.
              </Text>

              <Text style={styles.contractParagraph}>
                5. Client understands that even after exercising its best
                efforts, there are occasions when Youth may evade the custody of
                Interactive and its transportation team. In such situations,
                Interactive shall notify Client within 30 minutes of Youth
                escaping its custody and has Client{'\u2019'}s permission to
                contact any local law enforcement agencies for assistance with
                the situation. Further, Client agrees and consents that
                Interactive may employ the use of audio and video surveillance to
                protect themselves on from a legal standpoint; the footage will
                not be public record.
              </Text>

              <Text style={styles.contractParagraph}>
                6. Interactive may terminate this Agreement and its
                transportation services to Client and Youth if Client is in
                breach of any of its obligations under this Agreement or if
                Interactive is required to withdraw from said services to Client
                in accordance with the rules of professional conduct applicable
                to the transport agents used by Interactive. Further, Interactive
                may terminate this Agreement should it become aware of a
                situation wherein the transport agents or Youth are or will face
                physical or psychological harm should the transportation
                continue. In such cases, Interactive will immediately notify
                Client of the termination and inform Client where Youth may be
                picked-up, even if that means transferring custody of Youth to
                local law enforcement. Client may terminate this Agreement at any
                time subject to Client{'\u2019'}s obligation to pay Interactive
                as set forth above. Further, should Client terminate this
                Agreement during the transport of Youth, Client hereby agrees
                that Interactive may transfer custody of Youth to the nearest
                local law enforcement office or may wait for Client to come to
                the Youth{'\u2019'}s location to re-take custody of Youth.
                However, if Client takes longer than twenty-four hours to re-take
                custody of Youth, Interactive is authorized to exercise its sole
                discretion as to where to leave Youth, as well as to receive
                from Client an additional pay for the twenty-four-hour delay,
                plus expenses. In those cases where Interactive determines that
                it is in the Youth{'\u2019'}s best interest to wait for Client to
                arrive and re-take custody of Youth, Client shall pay Interactive
                a fee per twenty-four-hour period or part thereof, plus expenses.
              </Text>

              <Text style={styles.pageNumber}>4</Text>
            </View>

            <View style={styles.pageDivider} />

            {/* PAGE 5 */}
            <View style={styles.contractPage}>

              <Text style={styles.contractParagraph}>
                7. If it becomes necessary for Interactive to take any legal
                action to collect monies due or for any other matter under this
                contract, Client agrees to pay all costs of collection including,
                but not limited to, collection agency fees, certified letters,
                long-distance telephone calls, court costs, and reasonable
                attorney{'\u2019'}s fees. Client fully understands and agrees
                that in the event it becomes necessary to refer Client{'\u2019'}s
                account to a third-party agency as mentioned above, Client
                expressly grants Interactive the right to utilize work product
                and data gleaned from Client in order to defend Interactive
                {'\u2019'}s right to be paid for services rendered as is
                necessary.
              </Text>

              <Text style={styles.contractParagraph}>
                8. Client will hold Interactive harmless from damages, losses,
                costs, and expenses, including any attorney{'\u2019'}s fees or
                legal fees, suffered or incurred in connection with or arising
                out of claims based on the transportation of Youth, including any
                costs or attorney{'\u2019'}s fees to defend Interactive, its
                employees, or agents from any allegations made by Youth against
                them during the transportation process. In the event that
                Interactive becomes a party to a civil litigation due to the acts
                or actions of the Client, Client agrees to provide Interactive
                with legal representation of its choosing as well as pay any and
                all fines, fees, and expenses that may be incurred due to the
                acts or actions on the part of Client.
              </Text>

              <Text style={styles.contractParagraph}>
                9. Except as specifically provided above, Interactive disclaims
                all other warranties expressed or implied. This instrument
                contains the entire contract between both parties. Any other
                expressions of agreement, which are not outlined in this
                contract, are null and void. Any amendments or modifications of
                this agreement shall be in writing, duly executed by both
                parties, and appended to this document.
              </Text>

              <Text style={styles.contractParagraph}>
                10. This Agreement shall be interpreted according to the laws of
                the State of Texas.
              </Text>

              <Text style={styles.contractParagraph}>
                11. Each party irrevocably consents to exclusive jurisdiction and
                venue in the state and federal courts located in Williamson
                County, Texas.
              </Text>

              <Text style={styles.pageNumber}>5</Text>
            </View>

            <View style={styles.pageDivider} />

            {/* PAGE 6 */}
            <View style={styles.contractPage}>
              <Text style={styles.contractParagraph}>
                12. Any action relating to this Agreement, or to the services
                provided under this Agreement, whether sounding in contract or
                tort shall be brought within a court of competent jurisdiction in
                Williamson County, Texas.
              </Text>

              <Text style={[styles.contractSmall, { marginTop: 16 }]}>---</Text>
              <Text style={[styles.contractSmall, { marginTop: 8 }]}>
                (SEE NEXT PAGE FOR SIGNATURES)
              </Text>

              <Text style={styles.pageNumber}>6</Text>
            </View>

            <View style={styles.pageDivider} />

            {/* PAGE 7: Signature Page */}
            <View style={styles.contractPage}>
              <Text style={[styles.contractTitle, { marginBottom: 24 }]}>
                SIGNATURE PAGE
              </Text>

              <Text style={styles.contractParagraph}>
                I,{' '}
                <Text style={styles.contractFill}>
                  {clientPrintedName || legalGuardianName || '_____________________________'}
                </Text>{' '}
                (CLIENT) have read, understand and agree to the terms and
                conditions as set forth in this contract and hereby agree to
                retain Interactive Health, LLC.
              </Text>

              <Text style={[styles.contractParagraph, { marginBottom: 24 }]}>
                Signed this{' '}
                <Text style={styles.contractFill}>{todayDay}</Text> day of{' '}
                <Text style={styles.contractFill}>{todayMonth}</Text>,{' '}
                <Text style={styles.contractFill}>{todayYear}</Text> by:
              </Text>

              {renderSignatureField(
                "CLIENT's Signature",
                'contract',
                !!contractSignature,
              )}

              <View style={{ marginTop: 16 }}>
                <Text style={styles.contractSmall}>_______________________________</Text>
                <Text style={styles.contractSmall}>
                  Print name:{' '}
                  <Text style={styles.contractFill}>
                    {clientPrintedName || legalGuardianName || ''}
                  </Text>
                </Text>
              </View>

              <View style={{ marginTop: 24 }}>
                {agencySignature ? (
                  <View style={styles.signatureFieldWrapper}>
                    <View
                      style={[
                        styles.signatureField,
                        {
                          borderColor: colors.success,
                          borderStyle: 'solid',
                          backgroundColor: `${colors.success}15`,
                        },
                      ]}
                    >
                      <View style={styles.signatureFieldInner}>
                        <Text style={[styles.signatureCheckmark, { color: colors.success }]}>
                          {'\u2713'}
                        </Text>
                        <Text style={[styles.signatureFieldText, { color: colors.success }]}>
                          Agency Signed
                        </Text>
                      </View>
                    </View>
                    <Text style={{ color: '#000', fontSize: 12, marginTop: 4 }}>Interactive Health, LLC</Text>
                  </View>
                ) : (
                  <>
                    <Text style={styles.contractSmall}>_______________________________</Text>
                    <Text style={styles.contractSmall}>Interactive Health, LLC</Text>
                  </>
                )}
              </View>

              <View style={{ marginTop: 16 }}>
                <Text style={styles.contractSmall}>_______________________________</Text>
                <Text style={styles.contractSmall}>
                  Print name:{' '}
                  <Text style={styles.contractFill}>
                    {agencyPrintedName || ''}
                  </Text>
                </Text>
              </View>

              <Text style={[styles.pageNumber, { marginTop: 32 }]}>7</Text>
            </View>
          </View>
        </ScrollView>

        {/* Submit Button */}
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: colors.background,
              borderTopColor: colors.border,
              paddingBottom: insets.bottom + 16,
            },
          ]}
        >
          <TouchableOpacity
            onPress={submitForm}
            disabled={!allSignaturesComplete || isProcessing}
            style={[
              styles.primaryButton,
              {
                backgroundColor: allSignaturesComplete
                  ? colors.primary
                  : colors.surfaceSecondary,
              },
              isProcessing && styles.buttonDisabled,
            ]}
            activeOpacity={0.8}
          >
            {isProcessing ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text
                style={[
                  styles.primaryButtonText,
                  {
                    color: allSignaturesComplete
                      ? '#ffffff'
                      : colors.textSecondary,
                  },
                ]}
              >
                {allSignaturesComplete
                  ? 'Submit Signed Contract'
                  : 'Sign Both Fields to Submit'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* ─── Signature Modal ─── */}
        <Modal
          visible={signatureModalVisible}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setSignatureModalVisible(false)}
        >
          <GestureHandlerRootView
            style={[styles.container, { backgroundColor: colors.background }]}
          >
            {/* Modal Header */}
            <View
              style={[
                styles.modalHeader,
                {
                  paddingTop: insets.top + 8,
                  borderBottomColor: colors.border,
                },
              ]}
            >
              <TouchableOpacity onPress={() => setSignatureModalVisible(false)}>
                <Text style={[styles.modalClose, { color: colors.text }]}>
                  {'\u2715'}
                </Text>
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {activeSignatureField === 'authorization'
                  ? 'Authorization Signature'
                  : activeSignatureField === 'agency'
                    ? 'Agency Signature'
                    : 'Final Contract Signature'}
              </Text>
              <TouchableOpacity onPress={clearTempSignature}>
                <Text style={[styles.modalClear, { color: colors.error }]}>
                  Clear
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.signatureCanvasWrapper}>
              <Text
                style={[
                  styles.signatureInstructions,
                  { color: colors.textSecondary },
                ]}
              >
                Sign with your finger in the box below
              </Text>

              <GestureDetector gesture={signaturePanGesture}>
                <View
                  style={[
                    styles.signatureCanvas,
                    { borderColor: colors.border },
                  ]}
                >
                  <Svg style={{ flex: 1 }}>
                    {tempSignaturePaths.map((path, index) => (
                      <Path
                        key={index}
                        d={path}
                        stroke="#000000"
                        strokeWidth={3}
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}
                    {tempCurrentPath ? (
                      <Path
                        d={tempCurrentPath}
                        stroke="#000000"
                        strokeWidth={3}
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : null}
                  </Svg>
                </View>
              </GestureDetector>
            </View>

            {/* Apply Button */}
            <View
              style={{
                paddingHorizontal: 20,
                paddingBottom: insets.bottom + 20,
              }}
            >
              <TouchableOpacity
                onPress={applySignature}
                disabled={tempSignaturePaths.length === 0}
                style={[
                  styles.primaryButton,
                  {
                    backgroundColor:
                      tempSignaturePaths.length > 0
                        ? colors.primary
                        : colors.surfaceSecondary,
                  },
                ]}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.primaryButtonText,
                    {
                      color:
                        tempSignaturePaths.length > 0
                          ? '#ffffff'
                          : colors.textSecondary,
                    },
                  ]}
                >
                  {'\u2713'} Apply Signature
                </Text>
              </TouchableOpacity>
            </View>
          </GestureHandlerRootView>
        </Modal>

        {/* ─── Email Modal ─── */}
        <Modal
          visible={showEmailModal}
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setShowEmailModal(false)}
        >
          <View
            style={[
              styles.container,
              {
                backgroundColor: colors.background,
                paddingTop: insets.top + 20,
                paddingHorizontal: 20,
              },
            ]}
          >
            {/* Success header */}
            <View style={styles.emailModalHeader}>
              <View
                style={[
                  styles.completedIcon,
                  { backgroundColor: colors.successBg },
                ]}
              >
                <Text style={{ fontSize: 48 }}>{'\u2713'}</Text>
              </View>
              <Text style={[styles.completedTitle, { color: colors.text }]}>
                Contract Complete!
              </Text>
              <Text
                style={[
                  styles.completedSubtitle,
                  { color: colors.textSecondary },
                ]}
              >
                Your signed PDF has been generated. Send a copy via email?
              </Text>
            </View>

            {/* Recipient list */}
            <View
              style={[
                styles.emailRecipientsCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.emailRecipientsLabel,
                  { color: colors.textSecondary },
                ]}
              >
                Contract will be sent to:
              </Text>
              <Text style={[styles.emailRecipient, { color: colors.text }]}>
                {IYT_COMPANY_EMAIL}
              </Text>
              {guardianEmail.trim() ? (
                <Text style={[styles.emailRecipient, { color: colors.text }]}>
                  {guardianEmail}
                </Text>
              ) : null}
              {additionalEmails.map((email, index) => (
                <View key={index} style={styles.emailRecipientRow}>
                  <Text
                    style={[
                      styles.emailRecipient,
                      { color: colors.text, flex: 1 },
                    ]}
                  >
                    {email}
                  </Text>
                  <TouchableOpacity
                    onPress={() => removeEmail(email)}
                    style={{ padding: 4 }}
                  >
                    <Text style={{ color: colors.error, fontSize: 16 }}>
                      {'\u2715'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>

            {/* Add email */}
            <View
              style={[
                styles.addEmailCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.emailRecipientsLabel,
                  { color: colors.textSecondary, marginBottom: 12 },
                ]}
              >
                Add additional recipients (optional):
              </Text>
              <View style={styles.addEmailRow}>
                <TextInput
                  style={[
                    styles.addEmailInput,
                    {
                      backgroundColor: colors.background,
                      color: colors.text,
                      borderColor: colors.border,
                    },
                  ]}
                  placeholder="email@example.com"
                  placeholderTextColor={colors.textSecondary}
                  value={newEmailInput}
                  onChangeText={setNewEmailInput}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <TouchableOpacity
                  onPress={addEmail}
                  style={[
                    styles.addEmailButton,
                    { backgroundColor: colors.primary },
                  ]}
                >
                  <Text style={{ color: '#ffffff', fontSize: 20, fontWeight: '700' }}>
                    +
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Action buttons */}
            <View style={{ gap: 12, marginTop: 8 }}>
              <TouchableOpacity
                onPress={sendEmail}
                style={[
                  styles.primaryButton,
                  { backgroundColor: colors.primary },
                ]}
                activeOpacity={0.8}
              >
                <Text style={styles.primaryButtonText}>Send Email</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleSharePdf}
                style={[
                  styles.outlineButton,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.outlineButtonText,
                    { color: colors.textSecondary },
                  ]}
                >
                  Share PDF
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setShowEmailModal(false)}
                style={styles.textButton}
                activeOpacity={0.8}
              >
                <Text
                  style={[styles.textButtonText, { color: colors.textSecondary }]}
                >
                  Done
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  return null;
}

// ─── Styles ───────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  errorText: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 16,
  },
  retryButton: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 15,
  },

  // Step bar
  stepBar: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  stepBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepBarText: {
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },
  stepBarBack: {
    fontSize: 16,
    fontWeight: '600',
  },

  // Signature progress
  signatureProgress: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sigDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  sigDotCheck: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  sigCount: {
    fontSize: 12,
  },

  // Section
  section: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  chevron: {
    fontSize: 14,
    fontWeight: '600',
  },
  sectionContent: {
    marginTop: 16,
  },

  // Form fields
  fieldGroup: {
    marginBottom: 14,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  fieldInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
  },
  multilineInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },

  // Bottom bar
  bottomBar: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
  },

  // Buttons
  primaryButton: {
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  primaryButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
  outlineButton: {
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    borderWidth: 1,
  },
  outlineButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  textButton: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  textButtonText: {
    fontSize: 16,
  },
  buttonDisabled: {
    opacity: 0.6,
  },

  // Completed
  completedContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  completedIcon: {
    padding: 20,
    borderRadius: 24,
    marginBottom: 16,
  },
  completedTitle: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 8,
  },
  completedSubtitle: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24,
  },
  shareButton: {
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 12,
  },
  shareButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 16,
  },

  // Contract paper
  contractPaper: {
    backgroundColor: '#FFFFFF',
    margin: 16,
    borderRadius: 8,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  contractPage: {
    marginBottom: 32,
  },
  contractCompany: {
    color: '#000',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 4,
  },
  contractTitle: {
    color: '#000',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 24,
  },
  contractParagraph: {
    color: '#000',
    fontSize: 13,
    lineHeight: 22,
    marginBottom: 16,
  },
  contractSmall: {
    color: '#000',
    fontSize: 12,
  },
  contractFill: {
    textDecorationLine: 'underline',
    fontWeight: '600',
    color: '#1a1a2e',
  },
  pageDivider: {
    height: 1,
    backgroundColor: '#E0E0E0',
    marginVertical: 24,
  },
  pageNumber: {
    color: '#666',
    fontSize: 11,
    textAlign: 'right',
    marginTop: 16,
  },

  // Signature field
  signatureFieldWrapper: {
    marginBottom: 8,
  },
  signatureField: {
    height: 80,
    borderWidth: 2,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signatureFieldInner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  signatureCheckmark: {
    fontSize: 20,
    fontWeight: '700',
    marginRight: 8,
  },
  signatureFieldText: {
    fontSize: 14,
    fontWeight: '600',
  },

  // Signature modal
  modalHeader: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalClose: {
    fontSize: 24,
    fontWeight: '600',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  modalClear: {
    fontSize: 14,
    fontWeight: '600',
  },
  signatureCanvasWrapper: {
    flex: 1,
    padding: 20,
  },
  signatureInstructions: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 12,
  },
  signatureCanvas: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
  },

  // Email modal
  emailModalHeader: {
    alignItems: 'center',
    marginBottom: 30,
  },
  emailRecipientsCard: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
  },
  emailRecipientsLabel: {
    fontSize: 13,
    marginBottom: 8,
  },
  emailRecipient: {
    fontSize: 15,
    marginTop: 4,
  },
  emailRecipientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  addEmailCard: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
  },
  addEmailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addEmailInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    fontSize: 14,
    borderWidth: 1,
  },
  addEmailButton: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
