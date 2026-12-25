cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.10.2"
  sha256 arm:   "4dda7409a58bade869afb94ffeb47965cf209f4084fe6e15a51350fd9f92080a",
         intel: "3f37a243d95f7b66b1f6ec9913fa0705c3366658247456fe830b3a591d7ec7ea"

  url "https://github.com/reynrhq/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/reynrhq/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
