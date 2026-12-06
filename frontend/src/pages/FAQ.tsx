import React from 'react';
import { motion } from 'framer-motion';
import { ChevronDown, HelpCircle } from 'lucide-react';

const MotionDiv = motion.div as any;

const faqs = [
  {
    question: 'What is sourceguild?',
    answer: 'sourceguild is a decentralized marketplace that connects Web3 contributors with protocols. You can earn crypto by completing tasks like coding, design, content creation, and security audits. It functions as a trustless middle layer ensuring fair work and guaranteed payments.',
  },
  {
    question: 'How do I get paid?',
    answer: 'Payments are secured via smart contracts. When you start a bounty, the funds are escrowed. Once your submission is reviewed and approved by the protocol, the smart contract automatically releases the reward directly to your connected wallet.',
  },
  {
    question: 'Is there a service fee?',
    answer: 'We charge a small 2% fee to the bounty poster (the Protocol) upon successful completion. Contributors receive 100% of the listed reward amount. There are no hidden fees for earners.',
  },
  {
    question: 'What wallets are supported?',
    answer: 'We currently support all EVM-compatible wallets including MetaMask, Rainbow, Coinbase Wallet, and WalletConnect. We plan to add support for Solana and Cosmos ecosystems in Q4.',
  },
  {
    question: 'Can I work on multiple bounties at once?',
    answer: 'Yes, you can apply for multiple bounties. However, to maintain a high reputation score on the platform, we recommend only taking on tasks you can realistically complete within the deadline.',
  },
  {
    question: 'What happens if a dispute arises?',
    answer: 'If a protocol rejects your work unfairly, you can trigger a dispute mechanism. This summons a decentralized arbitration court (composed of high-reputation community members) to review the evidence and vote on the fund release.',
  },
  {
    question: 'How is my reputation score calculated?',
    answer: "Your reputation score is calculated on-chain based on the value of bounties completed, timeliness, and feedback ratings from protocols. Higher reputation unlocks exclusive 'Expert' tier bounties.",
  },
];

export const FAQ: React.FC = () => {
  const [openIndex, setOpenIndex] = React.useState<number | null>(0);

  return (
    <div className="page-wrapper" style={{ maxWidth: '56rem', paddingTop: '4rem' }}>

      {/* Header */}
      <div className="text-center mb-16">
        <div
          className="inline-flex items-center justify-center w-14 h-14 rounded-2xl mb-6"
          style={{ background: 'rgb(var(--accent-rgb) / 0.1)', border: '1px solid rgb(var(--accent-rgb) / 0.2)' }}
        >
          <HelpCircle className="w-6 h-6 text-violet-400" />
        </div>
        <h1 className="t-page-title mb-4">Frequently Asked Questions</h1>
        <p className="t-body max-w-xl mx-auto">
          Everything you need to know about the platform, bounties, and getting paid on-chain.
        </p>
      </div>

      {/* FAQ Items */}
      <div className="space-y-3.5">
        {faqs.map((faq, index) => {
          const isOpen = openIndex === index;
          return (
            <MotionDiv
              key={index}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.06, duration: 0.3 }}
              className="overflow-hidden rounded-xl transition-colors"
              style={{
                background: 'var(--surface)',
                border: `1px solid ${isOpen ? 'rgb(var(--accent-rgb) / 0.25)' : 'rgb(var(--line-rgb) / 0.07)'}`,
              }}
            >
              {/* Question button */}
              <button
                onClick={() => setOpenIndex(isOpen ? null : index)}
                className="w-full px-6 py-5 flex items-center justify-between text-left focus:outline-none"
              >
                <span className="t-card-title pr-4" style={{ color: isOpen ? 'var(--ink-1)' : 'var(--ink-2)' }}>
                  {faq.question}
                </span>
                <ChevronDown
                  className="w-4 h-4 flex-shrink-0 transition-transform duration-300"
                  style={{
                    color: isOpen ? 'var(--accent)' : 'var(--ink-4)',
                    transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  }}
                />
              </button>

              {/* Answer */}
              <div
                className="overflow-hidden transition-all duration-300 ease-in-out"
                style={{ maxHeight: isOpen ? '24rem' : '0' }}
              >
                <div
                  className="px-6 pb-6"
                  style={{ borderTop: '1px solid rgb(var(--line-rgb) / 0.07)' }}
                >
                  <p className="t-body pt-4">{faq.answer}</p>
                </div>
              </div>
            </MotionDiv>
          );
        })}
      </div>

      {/* Footer CTA */}
      <div className="mt-12 text-center">
        <p className="t-body">
          Still have questions?{' '}
          <a
            href="#"
            className="font-medium transition-colors hover:text-violet-300"
            style={{ color: 'var(--accent)' }}
          >
            Join our Discord
          </a>
        </p>
      </div>
    </div>
  );
};