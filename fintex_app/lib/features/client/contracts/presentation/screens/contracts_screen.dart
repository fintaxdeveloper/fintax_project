import 'package:flutter/material.dart';
import '../../../authentication/models/user_model.dart';
import '../../../documents/presentation/screens/contracts_screen.dart' as legacy;

class ContractsScreen extends StatelessWidget {
  final UserModel user;

  const ContractsScreen({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    return legacy.ContractsScreen(user: user);
  }
}
