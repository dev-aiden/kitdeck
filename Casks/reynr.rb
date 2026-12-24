cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.9.11"
  sha256 arm:   "5ca46795f44486ea049c92a7214e96133148dec450e1f0e2d1356825bedc3b8c",
         intel: "87cdcb4c58571398e6fa81cbee0b13de15a137fdca1e97f8ab273196c8e5af4b"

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
