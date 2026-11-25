import 'package:flutter/material.dart';
import '../../../../core/l10n/translations.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_snackbar.dart';
import '../../../../localization.dart';
import '../../../authentication/models/user_model.dart';
import '../widgets/action_needed_card.dart';
import 'company_details_view_screen.dart';

class MasterRecordsScreen extends StatefulWidget {
  final UserModel user;
  const MasterRecordsScreen({super.key, required this.user});

  @override
  State<MasterRecordsScreen> createState() => _MasterRecordsScreenState();
}

class _MasterRecordsScreenState extends State<MasterRecordsScreen> {
  String _legalForm = 'GmbH / UG'; // 'Sole proprietorship' or 'GmbH / UG'
  String _situationKey = 'existingSwitching';
  bool _hasEmployees = false;
  bool _authorizeAdviser = true;

  // 10 checklist items completion state
  final List<bool> _checklistState = [true, false, false, false, false, false, false, false, false, false];

  // Expanded form state for inline editing cards (collapsed by default)
  final Map<int, bool> _expandedForms = {};

  // Form controllers
  final _companyNameCtrl = TextEditingController(text: 'Muster Gastro GmbH');
  final _addressCtrl = TextEditingController(text: 'Hauptstraße 1, 63450 Hanau');
  String _industry = 'Restaurant / hotel';

  final _ibanCtrl = TextEditingController();
  final _accountHolderCtrl = TextEditingController();

  final _taxIdCtrl = TextEditingController();

  final _taxNoCtrl = TextEditingController(text: '035 228 61234');
  final _taxOfficeCtrl = TextEditingController(text: 'Hanau');

  final _employerNoCtrl = TextEditingController();

  final _bgNameCtrl = TextEditingController();
  final _bgNoCtrl = TextEditingController();
  final _bgPinCtrl = TextEditingController();

  // Previous adviser controllers
  final _firmNameCtrl = TextEditingController(text: 'Steuerbüro Beispiel & Partner');
  final _prevAddressCtrl = TextEditingController(text: 'Bahnhofstraße 5, 63450 Hanau');
  final _phoneCtrl = TextEditingController(text: '06181 123456');
  final _emailCtrl = TextEditingController(text: 'info@steuerbuero-beispiel.de');
  final _contactPersonCtrl = TextEditingController(text: 'Frau Schneider');

  @override
  void dispose() {
    _companyNameCtrl.dispose();
    _addressCtrl.dispose();
    _ibanCtrl.dispose();
    _accountHolderCtrl.dispose();
    _taxIdCtrl.dispose();
    _taxNoCtrl.dispose();
    _taxOfficeCtrl.dispose();
    _employerNoCtrl.dispose();
    _bgNameCtrl.dispose();
    _bgNoCtrl.dispose();
    _bgPinCtrl.dispose();
    _firmNameCtrl.dispose();
    _prevAddressCtrl.dispose();
    _phoneCtrl.dispose();
    _emailCtrl.dispose();
    _contactPersonCtrl.dispose();
    super.dispose();
  }

  void _toggleForm(int index) {
    setState(() {
      _expandedForms[index] = !(_expandedForms[index] ?? false);
    });
  }

  void _handleApply(int index) {
    setState(() {
      _checklistState[index] = true;
      _expandedForms[index] = false;
    });
    AppSnackbar.success(context, AppTranslations.translate('mrSavedSuccess'));
  }

  void _handleUpload(int index, String title) {
    AppSnackbar.success(
      context,
      AppTranslations.translate('mrDocUploaded').replaceAll('{title}', title),
    );
    setState(() {
      _checklistState[index] = true;
    });
  }

  void _handleRemove(int index) {
    setState(() {
      _checklistState[index] = false;
    });
    AppSnackbar.success(context, AppTranslations.translate('mrEntryRemoved'));
  }

  void _handleSign(int index) {
    setState(() {
      _checklistState[index] = true;
    });
    AppSnackbar.success(context, AppTranslations.translate('mrSignedSuccess'));
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<String>(
      valueListenable: AppTranslations.languageNotifier,
      builder: (context, lang, _) {
        final isDe = lang == 'de';
        final completedCount = _checklistState.where((e) => e).length;
        final legalFormDisplay = _legalForm == 'GmbH / UG'
            ? 'GmbH / UG'
            : AppTranslations.translate('soleProprietorship');

        return Scaffold(
          backgroundColor: AppColors.background,
          body: SafeArea(
            child: Column(
              children: [
                // Header
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  child: Row(
                    children: [
                      GestureDetector(
                        onTap: () => Navigator.pop(context),
                        child: Container(
                          width: 42,
                          height: 42,
                          decoration: BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(13),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(Icons.arrow_back_rounded, color: AppColors.textPrimary, size: 20),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          AppTranslations.translate('companyDetails'),
                          style: const TextStyle(
                            color: AppColors.textPrimary,
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: ListView(
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
                    children: [
                      ActionNeededCardWidget(
                        count: 5,
                        onTap: () {},
                        isDe: isDe,
                      ),
                      const SizedBox(height: 16),
                      // Green company profile header card
                      Container(
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          color: const Color(0xFF34D399),
                          borderRadius: BorderRadius.circular(24),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              AppTranslations.translate('yourCompanyProfile'),
                              style: const TextStyle(color: Color(0xFF064E3B), fontSize: 13, fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(height: 4),
                            const Text(
                              'Muster Gastro GmbH',
                              style: TextStyle(color: Color(0xFF022C22), fontSize: 20, fontWeight: FontWeight.w900),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '$legalFormDisplay • ${AppTranslations.translate(_situationKey)}',
                              style: const TextStyle(color: Color(0xFF064E3B), fontSize: 13, fontWeight: FontWeight.w600),
                            ),
                            const SizedBox(height: 14),
                            ClipRRect(
                              borderRadius: BorderRadius.circular(4),
                              child: LinearProgressIndicator(
                                value: completedCount / 8,
                                backgroundColor: const Color(0xFF059669).withValues(alpha: 0.3),
                                valueColor: const AlwaysStoppedAnimation<Color>(Color(0xFF022C22)),
                                minHeight: 6,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              '$completedCount of 8 done • 1 Documents',
                              style: const TextStyle(color: Color(0xFF064E3B), fontSize: 12, fontWeight: FontWeight.w700),
                            ),
                            const SizedBox(height: 16),
                            GestureDetector(
                              onTap: () {
                                Navigator.push(
                                  context,
                                  MaterialPageRoute(builder: (_) => CompanyDetailsViewScreen(user: widget.user)),
                                );
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 16),
                                decoration: BoxDecoration(
                                  color: const Color(0xFF0F172A),
                                  borderRadius: BorderRadius.circular(16),
                                ),
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    const Icon(Icons.play_arrow_rounded, color: Colors.white, size: 20),
                                    const SizedBox(width: 8),
                                    Text(
                                      AppTranslations.translate('viewAllData'),
                                      style: const TextStyle(color: Colors.white, fontSize: 14.5, fontWeight: FontWeight.w800),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 20),
                      Text(
                        AppTranslations.translate('mrSetupIntro'),
                        style: const TextStyle(color: AppColors.textSecondary, fontSize: 13, height: 1.35),
                      ),
                      const SizedBox(height: 24),
                      // Q1: Legal form
                      const Text('1', style: TextStyle(color: AppColors.primary, fontSize: 13, fontWeight: FontWeight.w900)),
                      const SizedBox(height: 2),
                      Text(
                        AppTranslations.translate('legalFormQuestion'),
                        style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          Expanded(
                            child: GestureDetector(
                              onTap: () => setState(() => _legalForm = 'Sole proprietorship'),
                              child: Container(
                                padding: const EdgeInsets.all(16),
                                decoration: BoxDecoration(
                                  color: AppColors.surface,
                                  borderRadius: BorderRadius.circular(16),
                                  border: Border.all(
                                    color: _legalForm == 'Sole proprietorship' ? const Color(0xFF10B981) : AppColors.border,
                                    width: _legalForm == 'Sole proprietorship' ? 1.5 : 1,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      AppTranslations.translate('soleProprietorship'),
                                      style: TextStyle(
                                        color: _legalForm == 'Sole proprietorship' ? const Color(0xFF10B981) : AppColors.textPrimary,
                                        fontSize: 14,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      AppTranslations.translate('inclFreelancers'),
                                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: GestureDetector(
                              onTap: () => setState(() => _legalForm = 'GmbH / UG'),
                              child: Container(
                                padding: const EdgeInsets.all(16),
                                decoration: BoxDecoration(
                                  color: AppColors.surface,
                                  borderRadius: BorderRadius.circular(16),
                                  border: Border.all(
                                    color: _legalForm == 'GmbH / UG' ? const Color(0xFF10B981) : AppColors.border,
                                    width: _legalForm == 'GmbH / UG' ? 1.5 : 1,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text(
                                      'GmbH / UG',
                                      style: TextStyle(color: Color(0xFF10B981), fontSize: 14, fontWeight: FontWeight.w800),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      AppTranslations.translate('limitedCompany'),
                                      style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 24),
                      // Q2: Situation
                      const Text('2', style: TextStyle(color: AppColors.primary, fontSize: 13, fontWeight: FontWeight.w900)),
                      const SizedBox(height: 2),
                      Text(
                        AppTranslations.translate('situationQuestion'),
                        style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 12),
                      for (final sit in const [
                        {'key': 'newBusiness', 'subKey': 'mrNewBusinessSub'},
                        {'key': 'existingNoAdvisor', 'subKey': 'mrExistingNoAdvisorSub'},
                        {'key': 'existingSwitching', 'subKey': 'mrExistingSwitchingSub'},
                      ]) ...[
                        GestureDetector(
                          onTap: () => setState(() => _situationKey = sit['key']!),
                          child: Container(
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.all(16),
                            decoration: BoxDecoration(
                              color: _situationKey == sit['key'] ? const Color(0xFF0F2C24) : AppColors.surface,
                              borderRadius: BorderRadius.circular(16),
                              border: Border.all(
                                color: _situationKey == sit['key'] ? const Color(0xFF10B981) : AppColors.border,
                                width: _situationKey == sit['key'] ? 1.5 : 1,
                              ),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  AppTranslations.translate(sit['key']!),
                                  style: TextStyle(
                                    color: _situationKey == sit['key'] ? const Color(0xFF6EE7B7) : AppColors.textPrimary,
                                    fontSize: 14.5,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  AppTranslations.translate(sit['subKey']!),
                                  style: TextStyle(
                                    color: _situationKey == sit['key'] ? Colors.white70 : AppColors.textSecondary,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(height: 24),
                      // Q3: Hire employees
                      const Text('3', style: TextStyle(color: AppColors.primary, fontSize: 13, fontWeight: FontWeight.w900)),
                      const SizedBox(height: 2),
                      Text(
                        AppTranslations.translate('hireEmployeesQuestion'),
                        style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          ChoiceChip(
                            label: Text(AppTranslations.translate('yes')),
                            selected: _hasEmployees,
                            onSelected: (_) => setState(() => _hasEmployees = true),
                          ),
                          const SizedBox(width: 10),
                          ChoiceChip(
                            label: Text(AppTranslations.translate('no')),
                            selected: !_hasEmployees,
                            onSelected: (_) => setState(() => _hasEmployees = false),
                          ),
                        ],
                      ),

                      // If existing switching adviser, show Your previous adviser section
                      if (_situationKey == 'existingSwitching') ...[
                        const SizedBox(height: 24),
                        const Text('4', style: TextStyle(color: AppColors.primary, fontSize: 13, fontWeight: FontWeight.w900)),
                        const SizedBox(height: 2),
                        Text(
                          AppTranslations.translate('yourPreviousAdviser'),
                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 16),
                        _buildTextField(AppTranslations.translate('firmName'), _firmNameCtrl),
                        const SizedBox(height: 12),
                        _buildTextField(AppTranslations.translate('address'), _prevAddressCtrl),
                        const SizedBox(height: 12),
                        _buildTextField(AppTranslations.translate('phone'), _phoneCtrl),
                        const SizedBox(height: 12),
                        _buildTextField(AppTranslations.translate('email'), _emailCtrl),
                        const SizedBox(height: 12),
                        _buildTextField(AppTranslations.translate('contactPerson'), _contactPersonCtrl),
                        const SizedBox(height: 14),
                        // Upload button for adviser letter
                        OutlinedButton(
                          onPressed: () {
                            AppSnackbar.success(context, AppTranslations.translate('mrDocUploaded').replaceAll('{title}', AppTranslations.translate('yourPreviousAdviser')));
                          },
                          style: OutlinedButton.styleFrom(
                            foregroundColor: AppColors.primary,
                            side: const BorderSide(color: AppColors.border),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            padding: const EdgeInsets.symmetric(vertical: 12),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(Icons.camera_alt_outlined, size: 16),
                              const SizedBox(width: 6),
                              Text(AppTranslations.translate('actionUpload'), style: const TextStyle(fontWeight: FontWeight.w700)),
                            ],
                          ),
                        ),
                        const SizedBox(height: 12),
                        CheckboxListTile(
                          title: Text(
                            AppTranslations.translate('authorizeAdviserNotice'),
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 13, fontWeight: FontWeight.w600),
                          ),
                          value: _authorizeAdviser,
                          onChanged: (v) => setState(() => _authorizeAdviser = v ?? true),
                          controlAffinity: ListTileControlAffinity.leading,
                          contentPadding: EdgeInsets.zero,
                          activeColor: const Color(0xFF10B981),
                        ),
                      ],

                      const SizedBox(height: 24),
                      // Q5: What we need from you
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(_situationKey == 'existingSwitching' ? '5' : '4', style: const TextStyle(color: AppColors.primary, fontSize: 13, fontWeight: FontWeight.w900)),
                              const SizedBox(height: 2),
                              Text(
                                AppTranslations.translate('whatWeNeedFromYou'),
                                style: const TextStyle(color: AppColors.textPrimary, fontSize: 17, fontWeight: FontWeight.w800),
                              ),
                            ],
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                            decoration: BoxDecoration(
                              color: AppColors.accentGoldLight,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              '$completedCount of 8 done',
                              style: const TextStyle(color: AppColors.accentGoldDark, fontSize: 11, fontWeight: FontWeight.w800),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 14),

                      // 1. Company Information
                      _checklistCardWithForm(
                        index: 0,
                        title: 'Company information *',
                        subtitle: 'Name, address, industry',
                        enteredText: 'Entered: ${_companyNameCtrl.text}, ${_addressCtrl.text}, $_industry',
                        formChildren: [
                          _buildTextField('Company name', _companyNameCtrl),
                          const SizedBox(height: 12),
                          _buildTextField('Address', _addressCtrl),
                          const SizedBox(height: 12),
                          const Text('Industry', style: TextStyle(color: AppColors.textPrimary, fontSize: 13, fontWeight: FontWeight.w700)),
                          const SizedBox(height: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
                            decoration: BoxDecoration(
                              color: AppColors.background,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: AppColors.border),
                            ),
                            child: DropdownButtonHideUnderline(
                              child: DropdownButton<String>(
                                value: _industry,
                                dropdownColor: AppColors.surface,
                                style: const TextStyle(color: AppColors.textPrimary, fontSize: 14, fontWeight: FontWeight.w600),
                                items: const [
                                  DropdownMenuItem(value: 'Restaurant / hotel', child: Text('Restaurant / hotel')),
                                  DropdownMenuItem(value: 'Retail / trade', child: Text('Retail / trade')),
                                  DropdownMenuItem(value: 'Services', child: Text('Services')),
                                ],
                                onChanged: (v) => setState(() => _industry = v ?? 'Restaurant / hotel'),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // 2. ID of all managing directors
                      _checklistCardUpload(index: 1, title: 'ID of all managing directors and shareholders *', subtitle: 'ID card or passport, front and back'),
                      const SizedBox(height: 12),

                      // 3. Trade registration
                      _checklistCardUpload(index: 2, title: 'Trade registration *', subtitle: 'Confirmation from the trade office'),
                      const SizedBox(height: 12),

                      // 4. Notary documents
                      _checklistCardUpload(index: 3, title: 'Notary documents *', subtitle: 'Articles, shareholder list, register application'),
                      const SizedBox(height: 12),

                      // 5. Business bank account
                      _checklistCardWithForm(
                        index: 4,
                        title: 'Business bank account *',
                        subtitle: 'Photo of bank card or statement – or type the IBAN',
                        formChildren: [
                          _buildTextField('IBAN', _ibanCtrl),
                          const SizedBox(height: 12),
                          _buildTextField('Account holder', _accountHolderCtrl),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // 6. Shareholders personal tax IDs
                      _checklistCardWithForm(
                        index: 5,
                        title: 'Shareholders’ personal tax IDs',
                        badge: 'optional',
                        subtitle: '11 digits. Letter from the Federal Tax Office or type it',
                        formChildren: [
                          _buildTextField('Tax ID', _taxIdCtrl),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // 7. Tax number and tax office
                      _checklistCardWithForm(
                        index: 6,
                        title: 'Tax number and tax office *',
                        subtitle: 'Last tax assessment or tax office letter – or type it',
                        enteredText: 'Entered: ${_taxNoCtrl.text}, ${_taxOfficeCtrl.text}',
                        formChildren: [
                          _buildTextField('Tax number', _taxNoCtrl),
                          const SizedBox(height: 12),
                          _buildTextField('Tax office', _taxOfficeCtrl),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // 8. Employer number
                      _checklistCardWithForm(
                        index: 7,
                        title: 'Employer number',
                        badge: 'optional',
                        subtitle: '8 digits, letter from the Federal Employment Agency – or type it',
                        formChildren: [
                          _buildTextField('Employer number', _employerNoCtrl),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // 9. Employers' liability insurance (BG)
                      _checklistCardWithForm(
                        index: 8,
                        title: 'Employers’ liability insurance (BG)',
                        badge: 'optional',
                        subtitle: 'BG name, company number and PIN – or upload the BG letter',
                        formChildren: [
                          _buildTextField('BG name', _bgNameCtrl),
                          const SizedBox(height: 12),
                          _buildTextField('Company number (15 digits)', _bgNoCtrl),
                          const SizedBox(height: 12),
                          _buildTextField('PIN', _bgPinCtrl),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // 10. Engagement and power of attorney
                      _checklistCardSign(index: 9, title: 'Engagement and power of attorney *', subtitle: 'Sign digitally so we may deal with the tax office and authorities for you'),

                      const SizedBox(height: 20),
                      // We take care of this
                      Container(
                        padding: const EdgeInsets.all(18),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0F172A),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              AppTranslations.translate('weTakeCareOfThis'),
                              style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 10),
                            for (final bulletKey in const [
                              'mrCareBullet1',
                              'mrCareBullet2',
                              'mrCareBullet3',
                              'mrCareBullet4',
                              'mrCareBullet5',
                              'mrCareBullet6',
                            ]) ...[
                              Padding(
                                padding: const EdgeInsets.only(bottom: 6),
                                child: Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text('• ', style: TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.w900)),
                                    Expanded(
                                      child: Text(
                                        AppTranslations.translate(bulletKey),
                                        style: const TextStyle(color: Colors.white70, fontSize: 12.5, height: 1.35),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                // Bottom CTA
                Container(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
                  decoration: const BoxDecoration(
                    color: AppColors.background,
                    border: Border(top: BorderSide(color: AppColors.borderLight)),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          onPressed: () => AppSnackbar.success(context, AppTranslations.translate('mrDraftSaved')),
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            side: const BorderSide(color: AppColors.border),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                          child: Text(
                            AppTranslations.translate('saveDraft'),
                            style: const TextStyle(color: AppColors.textPrimary, fontWeight: FontWeight.w700, fontSize: 14.5),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        flex: 2,
                        child: ElevatedButton(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF10B981),
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            elevation: 0,
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                          ),
                          onPressed: () {
                            AppSnackbar.success(context, AppTranslations.translate('mrSentToFinTax'));
                            Navigator.pop(context);
                          },
                          child: Text(
                            AppTranslations.translate('sendToFinTax'),
                            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildTextField(String label, TextEditingController ctrl) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(color: AppColors.textPrimary, fontSize: 13, fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        TextField(
          controller: ctrl,
          style: const TextStyle(color: AppColors.textPrimary, fontSize: 14, fontWeight: FontWeight.w600),
          decoration: InputDecoration(
            filled: true,
            fillColor: AppColors.background,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.border)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.border)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: AppColors.primary)),
          ),
        ),
      ],
    );
  }

  Widget _checklistCardWithForm({
    required int index,
    required String title,
    required String subtitle,
    String? badge,
    String? enteredText,
    required List<Widget> formChildren,
  }) {
    final checked = _checklistState[index];
    final isExpanded = _expandedForms[index] ?? false;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: checked ? const Color(0xFF10B981) : AppColors.border,
          width: checked ? 1.5 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              GestureDetector(
                onTap: () => setState(() => _checklistState[index] = !checked),
                child: Container(
                  width: 24,
                  height: 24,
                  decoration: BoxDecoration(
                    color: checked ? const Color(0xFF10B981) : Colors.transparent,
                    borderRadius: BorderRadius.circular(7),
                    border: Border.all(
                      color: checked ? const Color(0xFF10B981) : AppColors.borderStrong,
                      width: 2,
                    ),
                  ),
                  child: checked ? const Icon(Icons.check_rounded, color: Colors.white, size: 16) : null,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            title,
                            style: const TextStyle(
                              color: AppColors.textPrimary,
                              fontSize: 14.5,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        if (badge != null)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: AppColors.background,
                              borderRadius: BorderRadius.circular(6),
                              border: Border.all(color: AppColors.border),
                            ),
                            child: Text(
                              badge,
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 10,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      subtitle,
                      style: const TextStyle(
                        color: AppColors.textSecondary,
                        fontSize: 12.5,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (enteredText != null && checked && !isExpanded) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.background,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(
                enteredText,
                style: const TextStyle(
                  color: Color(0xFF10B981),
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
          const SizedBox(height: 14),
          if (isExpanded) ...[
            ...formChildren,
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _toggleForm(index),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(AppTranslations.translate('cancel'), style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ElevatedButton(
                    onPressed: () => _handleApply(index),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF10B981),
                      foregroundColor: Colors.white,
                      elevation: 0,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(AppTranslations.translate('apply'), style: const TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ),
              ],
            ),
          ] else if (checked) ...[
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _handleRemove(index),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(AppTranslations.translate('remove'), style: const TextStyle(fontWeight: FontWeight.w700)),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _toggleForm(index),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.textPrimary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.edit_outlined, size: 16),
                        const SizedBox(width: 6),
                        Text(AppTranslations.translate('edit'), style: const TextStyle(fontWeight: FontWeight.w700)),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ] else ...[
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _handleUpload(index, title),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.primary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.camera_alt_outlined, size: 16),
                        const SizedBox(width: 6),
                        Text(AppTranslations.translate('actionUpload'), style: const TextStyle(fontWeight: FontWeight.w700)),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => _toggleForm(index),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.primary,
                      side: const BorderSide(color: AppColors.border),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const Icon(Icons.keyboard_outlined, size: 16),
                        const SizedBox(width: 6),
                        Text(AppTranslations.translate('typeIn'), style: const TextStyle(fontWeight: FontWeight.w700)),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _checklistCardUpload({
    required int index,
    required String title,
    required String subtitle,
  }) {
    final checked = _checklistState[index];
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: checked ? const Color(0xFF10B981) : AppColors.border,
          width: checked ? 1.5 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              GestureDetector(
                onTap: () => setState(() => _checklistState[index] = !checked),
                child: Container(
                  width: 24,
                  height: 24,
                  decoration: BoxDecoration(
                    color: checked ? const Color(0xFF10B981) : Colors.transparent,
                    borderRadius: BorderRadius.circular(7),
                    border: Border.all(
                      color: checked ? const Color(0xFF10B981) : AppColors.borderStrong,
                      width: 2,
                    ),
                  ),
                  child: checked ? const Icon(Icons.check_rounded, color: Colors.white, size: 16) : null,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: const TextStyle(color: AppColors.textPrimary, fontSize: 14.5, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 3),
                    Text(subtitle, style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5)),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(
              onPressed: () => _handleUpload(index, title),
              style: OutlinedButton.styleFrom(
                foregroundColor: checked ? AppColors.textPrimary : AppColors.primary,
                side: const BorderSide(color: AppColors.border),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                padding: const EdgeInsets.symmetric(vertical: 12),
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(checked ? Icons.refresh_rounded : Icons.camera_alt_outlined, size: 16),
                  const SizedBox(width: 6),
                  Text(checked ? (Tr.currentLang == 'de' ? 'Ersetzen' : 'Replace') : AppTranslations.translate('actionUpload'), style: const TextStyle(fontWeight: FontWeight.w700)),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _checklistCardSign({
    required int index,
    required String title,
    required String subtitle,
  }) {
    final checked = _checklistState[index];
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: checked ? const Color(0xFF10B981) : AppColors.border,
          width: checked ? 1.5 : 1,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              GestureDetector(
                onTap: () => setState(() => _checklistState[index] = !checked),
                child: Container(
                  width: 24,
                  height: 24,
                  decoration: BoxDecoration(
                    color: checked ? const Color(0xFF10B981) : Colors.transparent,
                    borderRadius: BorderRadius.circular(7),
                    border: Border.all(
                      color: checked ? const Color(0xFF10B981) : AppColors.borderStrong,
                      width: 2,
                    ),
                  ),
                  child: checked ? const Icon(Icons.check_rounded, color: Colors.white, size: 16) : null,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: const TextStyle(color: AppColors.textPrimary, fontSize: 14.5, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 3),
                    Text(subtitle, style: const TextStyle(color: AppColors.textSecondary, fontSize: 12.5)),
                  ],
                ),
              ),
            ],
          ),
          if (checked) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.background,
                borderRadius: BorderRadius.circular(10),
              ),
              child: const Text(
                '✓ Signed',
                style: TextStyle(color: Color(0xFF10B981), fontSize: 12, fontWeight: FontWeight.w600),
              ),
            ),
          ],

          const SizedBox(height: 14),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(
              onPressed: () => checked ? _handleRemove(index) : _handleSign(index),
              style: OutlinedButton.styleFrom(
                foregroundColor: checked ? AppColors.error : AppColors.primary,
                side: const BorderSide(color: AppColors.border),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                padding: const EdgeInsets.symmetric(vertical: 12),
              ),

              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(checked ? Icons.delete_outline_rounded : Icons.edit_outlined, size: 16),
                  const SizedBox(width: 6),
                  Text(checked ? AppTranslations.translate('remove') : AppTranslations.translate('signNow'), style: const TextStyle(fontWeight: FontWeight.w700)),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
