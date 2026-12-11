const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = 'https://zwowxgwznzqqhmveyjej.supabase.co';
const supabaseKey = 'sb_publishable_o01FTVA-wZiaMz8Y0hLJMA_EUfUd4gM';

const supabase = createClient(supabaseUrl, supabaseKey);

async function initializeDatabase() {
  try {
    // Verifica a comunicação com o Supabase testando o acesso às tabelas esperadas
    const { error: usersError } = await supabase
      .from('users')
      .select('id')
      .limit(1);

    const { error: transactionsError } = await supabase
      .from('transactions')
      .select('id')
      .limit(1);

    if (usersError || transactionsError) {
      console.warn(
        'Aviso na verificação das tabelas no Supabase:',
        usersError?.message || transactionsError?.message
      );
      console.log(
        'Certifique-se de que as tabelas "users" e "transactions" foram criadas no painel do Supabase.'
      );
    } else {
      console.log('Conectado ao Supabase e tabelas "users" / "transactions" acessíveis.');
    }
  } catch (err) {
    console.error('Erro ao inicializar conexão com o Supabase:', err.message);
  }
}

// Mantém `initializeDatabase` disponível e expõe os métodos principais do cliente Supabase
supabase.initializeDatabase = initializeDatabase;

module.exports = supabase;